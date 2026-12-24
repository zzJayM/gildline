import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { currentActor } from "./actor";
import { dataRoot } from "./data-root";
import { newId, sql } from "./db";
import { installRepoGuards } from "./protect";
import { assertGitRef } from "./git-ref";
import { getRepository, repoDiskPath, runGit } from "./repos";
import { createIssue, createProject, createReview, getProjectByKey, updateReviewStatus } from "./store";
import { InputError } from "./validate";

const ISSUE_LIMIT = 40;
const PULL_LIMIT = 40;

export type GithubRepoInfo = {
  owner: string;
  name: string;
  description: string;
  defaultBranch: string;
  private: boolean;
  visibility?: string;
  htmlUrl: string;
};

export type GithubIssueInfo = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
};

export type GithubPullInfo = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  merged: boolean;
  sourceRef: string;
  targetRef: string;
};

export type GithubReader = {
  getRepo(owner: string, name: string): Promise<GithubRepoInfo>;
  listIssues(owner: string, name: string): Promise<GithubIssueInfo[]>;
  listPulls(owner: string, name: string): Promise<GithubPullInfo[]>;
  clone(owner: string, name: string, destination: string): Promise<void>;
};

export type GithubImportResult = {
  repositoryName: string;
  projectKey: string;
  issueCount: number;
  reviewCount: number;
  sourceUrl: string;
};

export function parseGithubRepository(input: string): { owner: string; name: string; sourceUrl: string } {
  const trimmed = input.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  const match =
    trimmed.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i) ??
    trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) {
    throw new InputError("Enter a GitHub repository as owner/name or a github.com address");
  }
  const owner = match[1];
  const name = match[2];
  if (!owner || !name || owner === "." || name === ".") {
    throw new InputError("Enter a GitHub repository as owner/name or a github.com address");
  }
  return { owner, name, sourceUrl: `https://github.com/${owner}/${name}` };
}

function githubHeaders(): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "Gildline",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function publicCloneEnv(): Record<string, string> {
  const env: Record<string, string> = {
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "credential.helper",
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "http.extraHeader",
    GIT_CONFIG_VALUE_1: "",
  };
  for (const key of ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"] as const) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

async function githubJson(pathname: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com${pathname}`, { headers: githubHeaders() });
  } catch {
    throw new InputError("GitHub could not be reached. Nothing was imported.");
  }
  if (response.status === 404) {
    throw new InputError("That repository could not be read. It may be private, missing, or mistyped.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new InputError("That repository could not be read. Only a public GitHub repository can be imported.");
  }
  if (!response.ok) {
    throw new InputError("GitHub could not be read just now. Nothing was imported.");
  }
  return response.json();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export const liveGithubReader: GithubReader = {
  async getRepo(owner, name) {
    const row = asRecord(await githubJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`));
    const repoName = String(row.name ?? "");
    const repoOwner = String(asRecord(row.owner).login ?? owner);
    if (!repoName) throw new InputError("That repository could not be read. It may be private, missing, or mistyped.");
    return {
      owner: repoOwner,
      name: repoName,
      description: String(row.description ?? ""),
      defaultBranch: String(row.default_branch ?? "main"),
      private: row.private === true || (typeof row.visibility === "string" && row.visibility !== "public"),
      visibility: typeof row.visibility === "string" ? row.visibility : undefined,
      htmlUrl: String(row.html_url ?? `https://github.com/${owner}/${name}`),
    };
  },
  async listIssues(owner, name) {
    const rows = await githubJson(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues?state=all&per_page=100`,
    );
    if (!Array.isArray(rows)) return [];
    return rows
      .map(asRecord)
      .filter((row) => !row.pull_request)
      .slice(0, ISSUE_LIMIT)
      .map((row) => ({
        number: Number(row.number ?? 0),
        title: String(row.title ?? "Untitled issue"),
        body: String(row.body ?? ""),
        state: row.state === "closed" ? "closed" : "open",
      }));
  },
  async listPulls(owner, name) {
    const rows = await githubJson(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls?state=all&per_page=${PULL_LIMIT}`,
    );
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, PULL_LIMIT).map((item) => {
      const row = asRecord(item);
      return {
        number: Number(row.number ?? 0),
        title: String(row.title ?? "Untitled review"),
        body: String(row.body ?? ""),
        state: row.state === "closed" ? "closed" : "open",
        merged: Boolean(row.merged_at),
        sourceRef: String(asRecord(row.head).ref ?? "unknown"),
        targetRef: String(asRecord(row.base).ref ?? "main"),
      };
    });
  },
  async clone(owner, name, destination) {
    try {
      await runGit(
        [
          "-c",
          "credential.helper=",
          "-c",
          "http.extraHeader=",
          "clone",
          "--bare",
          `https://github.com/${owner}/${name}.git`,
          destination,
        ],
        undefined,
        publicCloneEnv() as NodeJS.ProcessEnv,
      );
    } catch {
      throw new InputError("The repository files could not be copied. Check the address and try again.");
    }
  },
};

function localRepoName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 63);
  if (!cleaned) throw new InputError("That repository name cannot be stored in Gildline");
  return cleaned;
}

async function unusedProjectKey(base: string): Promise<string> {
  const root = base.replace(/[^A-Z0-9]/g, "").slice(0, 10) || "IMPORT";
  for (let index = 0; index < 20; index += 1) {
    const key = index === 0 ? root : `${root.slice(0, 8)}${index + 1}`;
    if (!(await getProjectByKey(key))) return key;
  }
  throw new InputError("Could not find a free project key for this import");
}

function importedRef(value: string, fallback: string): string {
  try {
    return assertGitRef(clip(value || fallback, 120));
  } catch {
    return fallback;
  }
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

export async function importGithubRepository(
  input: string,
  reader: GithubReader = liveGithubReader,
): Promise<GithubImportResult> {
  const parsed = parseGithubRepository(input);
  const actor = await currentActor();
  const info = await reader.getRepo(parsed.owner, parsed.name);
  if (info.private || (info.visibility !== undefined && info.visibility !== "public")) {
    throw new InputError("Private repositories cannot be imported. Enter a public GitHub repository.");
  }
  const repoName = localRepoName(info.name);
  if (await getRepository(repoName)) {
    throw new InputError("A repository with that name is already in this workshop");
  }

  const staging = path.join(dataRoot(), "imports", `${actor.workspaceId}-${newId()}.git`);
  await mkdir(path.dirname(staging), { recursive: true });
  let projectId = "";
  let repositoryId = "";
  let disk = "";
  try {
    await reader.clone(info.owner, info.name, staging);
    const issues = await reader.listIssues(info.owner, info.name);
    const pulls = await reader.listPulls(info.owner, info.name);
    const project = await createProject({
      key: await unusedProjectKey(info.name.toUpperCase()),
      name: clip(info.name, 80),
      summary: clip(info.description || `Imported from ${parsed.sourceUrl}`, 280),
    });
    projectId = project.id;
    disk = repoDiskPath(actor.workspaceId, repoName);
    await mkdir(path.dirname(disk), { recursive: true });
    await rename(staging, disk);
    const createdAt = new Date().toISOString();
    repositoryId = newId();
    await sql(
      `insert into repositories (id, workspace_id, project_id, name, summary, default_branch, created_at, source_url)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        repositoryId,
        actor.workspaceId,
        project.id,
        repoName,
        clip(info.description, 280),
        info.defaultBranch || "main",
        createdAt,
        parsed.sourceUrl,
      ],
    );
    await sql("update projects set repository_id = $2 where id = $1 and workspace_id = $3", [
      project.id,
      repositoryId,
      actor.workspaceId,
    ]);
    await installRepoGuards({
      id: repositoryId,
      workspaceId: actor.workspaceId,
      projectId: project.id,
      name: repoName,
      summary: clip(info.description, 280),
      defaultBranch: info.defaultBranch || "main",
      createdAt,
    });

    for (const issue of issues) {
      await createIssue({
        projectId: project.id,
        title: clip(issue.title || `Issue ${issue.number}`, 160),
        body: clip(`${issue.body}\n\nImported from GitHub issue ${issue.number}.`.trim(), 4000),
        status: issue.state === "closed" ? "done" : "backlog",
        priority: "medium",
        assigneeId: null,
        labels: [`github-${issue.number}`],
      });
    }

    for (const pull of pulls) {
      const review = await createReview({
        projectId: project.id,
        title: clip(pull.title || `Review ${pull.number}`, 160),
        summary: clip(`${pull.body}\n\nImported from GitHub pull request ${pull.number}.`.trim(), 2000),
        authorId: null,
        reviewerId: null,
        sourceRef: importedRef(pull.sourceRef, "imported"),
        targetRef: importedRef(pull.targetRef || info.defaultBranch, "main"),
        issueId: null,
      });
      if (pull.merged) await updateReviewStatus(review.id, "landed");
      else if (pull.state === "closed") await updateReviewStatus(review.id, "closed");
    }

    await sql(
      `insert into github_imports
        (id, workspace_id, repository_id, project_id, source_url, owner_name, repo_name, issue_count, review_count, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        newId(),
        actor.workspaceId,
        repositoryId,
        project.id,
        parsed.sourceUrl,
        info.owner,
        info.name,
        issues.length,
        pulls.length,
        createdAt,
      ],
    );

    return {
      repositoryName: repoName,
      projectKey: project.key,
      issueCount: issues.length,
      reviewCount: pulls.length,
      sourceUrl: parsed.sourceUrl,
    };
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    if (disk) await rm(disk, { recursive: true, force: true }).catch(() => undefined);
    if (projectId) await discardImport(actor.workspaceId, projectId, repositoryId).catch(() => undefined);
    throw error;
  }
}

async function discardImport(workspaceId: string, projectId: string, repositoryId: string): Promise<void> {
  await sql("delete from github_imports where workspace_id = $1 and project_id = $2", [workspaceId, projectId]);
  await sql("delete from reviews where workspace_id = $1 and project_id = $2", [workspaceId, projectId]);
  await sql("delete from issues where workspace_id = $1 and project_id = $2", [workspaceId, projectId]);
  if (repositoryId) {
    await sql("delete from repositories where workspace_id = $1 and id = $2", [workspaceId, repositoryId]);
  }
  await sql("delete from projects where workspace_id = $1 and id = $2", [workspaceId, projectId]);
}
