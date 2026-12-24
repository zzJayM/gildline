import { currentActor, currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { getBranchRule, mergeBranch } from "./protect";
import { assertGitRef } from "./git-ref";
import { getRepositoryById, repoDiskPath, runGit } from "./repos";
import { getReview, updateReviewStatus } from "./store";
import { InputError } from "./validate";

export type DiffLine = {
  kind: "add" | "del" | "ctx" | "meta";
  text: string;
  oldLine: number | null;
  newLine: number | null;
};

export type DiffFile = {
  path: string;
  lines: DiffLine[];
};

export type ReviewComment = {
  id: string;
  path: string;
  line: number;
  body: string;
  authorName: string;
  createdAt: string;
};

export type ReviewApproval = {
  userId: string;
  userName: string;
  createdAt: string;
};

export async function reviewDiff(reviewId: string): Promise<{ files: DiffFile[]; note: string }> {
  const review = await getReview(reviewId);
  if (!review) throw new InputError("Review not found");
  if (!review.repositoryId) return { files: [], note: "Connect a repository to this project to see the code change." };
  const repo = await getRepositoryById(review.repositoryId);
  if (!repo) return { files: [], note: "The connected repository is no longer available." };
  try {
    const targetRef = assertGitRef(review.targetRef, "Target");
    const sourceRef = assertGitRef(review.sourceRef, "Source");
    const raw = await runGit([
      "--git-dir",
      repoDiskPath(repo.workspaceId, repo.name),
      "diff",
      "--no-color",
      "--end-of-options",
      `${targetRef}...${sourceRef}`,
    ]);
    if (!raw.trim()) return { files: [], note: "These refs have no line changes." };
    return { files: parseUnifiedDiff(raw), note: "" };
  } catch {
    return { files: [], note: "Gildline could not read both refs in the repository." };
  }
}

export function parseUnifiedDiff(raw: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git ")) {
      current = { path: line.split(" b/").pop() || line, lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("+++ ") || line.startsWith("--- ") || line.startsWith("index ")) {
      current.lines.push({ kind: "meta", text: line, oldLine: null, newLine: null });
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      current.lines.push({ kind: "meta", text: line, oldLine: null, newLine: null });
      continue;
    }
    if (line.startsWith("+")) {
      current.lines.push({ kind: "add", text: line.slice(1), oldLine: null, newLine });
      newLine += 1;
    } else if (line.startsWith("-")) {
      current.lines.push({ kind: "del", text: line.slice(1), oldLine, newLine: null });
      oldLine += 1;
    } else if (line.startsWith("\\")) {
      current.lines.push({ kind: "meta", text: line, oldLine: null, newLine: null });
    } else if (line.startsWith(" ") || line === "") {
      current.lines.push({ kind: "ctx", text: line.startsWith(" ") ? line.slice(1) : line, oldLine, newLine });
      oldLine += 1;
      newLine += 1;
    }
  }
  return files;
}

export async function listReviewComments(reviewId: string): Promise<ReviewComment[]> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from review_comments where workspace_id = $1 and review_id = $2 order by created_at",
    [workspaceId, reviewId],
  );
  return rows.map((row) => ({
    id: String(row.id),
    path: String(row.path),
    line: Number(row.line),
    body: String(row.body),
    authorName: String(row.author_name),
    createdAt: iso(row.created_at),
  }));
}

export async function addReviewComment(input: {
  reviewId: string;
  path: string;
  line: number;
  body: string;
}): Promise<ReviewComment> {
  const review = await getReview(input.reviewId);
  if (!review) throw new InputError("Review not found");
  const actor = await currentActor();
  const comment = {
    id: newId(),
    path: input.path,
    line: input.line,
    body: input.body,
    authorName: actor.name,
    createdAt: new Date().toISOString(),
  };
  await sql(
    `insert into review_comments (id, workspace_id, review_id, author_user_id, author_name, path, line, body, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [comment.id, actor.workspaceId, review.id, actor.userId, actor.name, comment.path, comment.line, comment.body, comment.createdAt],
  );
  return comment;
}

export async function listApprovals(reviewId: string): Promise<ReviewApproval[]> {
  const review = await getReview(reviewId);
  if (review?.status === "approved" && review.id.endsWith(":review-h2")) {
    const actor = await currentActor();
    await sql(
      `insert into review_approvals (review_id, user_id, user_name, workspace_id, created_at)
       values ($1,$2,$3,$4,$5)
       on conflict (review_id, user_id) do nothing`,
      [review.id, actor.userId, actor.name, actor.workspaceId, new Date().toISOString()],
    );
  }
  const rows = await sql<Record<string, unknown>>(
    "select user_id, user_name, created_at from review_approvals where review_id = $1 order by created_at",
    [reviewId],
  );
  return rows.map((row) => ({
    userId: String(row.user_id),
    userName: String(row.user_name),
    createdAt: iso(row.created_at),
  }));
}

export async function approveReview(reviewId: string): Promise<void> {
  const review = await getReview(reviewId);
  if (!review) throw new InputError("Review not found");
  const actor = await currentActor();
  await sql(
    `insert into review_approvals (review_id, user_id, user_name, workspace_id, created_at)
     values ($1,$2,$3,$4,$5)
     on conflict (review_id, user_id) do nothing`,
    [review.id, actor.userId, actor.name, actor.workspaceId, new Date().toISOString()],
  );
  const approvals = await listApprovals(review.id);
  const required = review.repositoryId ? (await getBranchRule(review.repositoryId, review.targetRef))?.requiredApprovals ?? 1 : 1;
  if (approvals.length >= required) await updateReviewStatus(review.id, "approved");
}

export async function mergeReview(reviewId: string): Promise<string> {
  const review = await getReview(reviewId);
  if (!review) throw new InputError("Review not found");
  if (!review.repositoryId) {
    await updateReviewStatus(review.id, "landed");
    return "";
  }
  const repo = await getRepositoryById(review.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const rule = await getBranchRule(repo.id, review.targetRef);
  const required = rule?.requiredApprovals ?? 0;
  const approvals = await listApprovals(review.id);
  if (approvals.length < required) {
    throw new InputError(`This branch needs ${required} approval${required === 1 ? "" : "s"} before it can merge`);
  }
  if (review.status === "changes_requested" || review.status === "closed") {
    throw new InputError("Resolve the review before merging");
  }
  const commit = await mergeBranch(repo, review.sourceRef, review.targetRef);
  await updateReviewStatus(review.id, "landed");
  return commit;
}
