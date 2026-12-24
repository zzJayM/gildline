import { chmod, copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { currentWorkspaceId } from "./actor";
import { newId, sql } from "./db";
import { assertGitBranch, assertGitRef } from "./git-ref";
import { getRepositoryById, repoDiskPath, runGit, type Repository } from "./repos";
import { InputError } from "./validate";

export type BranchRule = {
  id: string;
  repositoryId: string;
  branch: string;
  protectPushes: boolean;
  requiredApprovals: number;
};

export async function listBranchRules(repositoryId: string): Promise<BranchRule[]> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from branch_rules where workspace_id = $1 and repository_id = $2 order by branch",
    [workspaceId, repositoryId],
  );
  return rows.map(mapRule);
}

export async function getBranchRule(repositoryId: string, branch: string): Promise<BranchRule | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from branch_rules where workspace_id = $1 and repository_id = $2 and branch = $3",
    [workspaceId, repositoryId, branch],
  );
  return rows[0] ? mapRule(rows[0]) : null;
}

export async function saveBranchRule(input: {
  repositoryId: string;
  branch: string;
  protectPushes: boolean;
  requiredApprovals: number;
}): Promise<BranchRule> {
  const repo = await getRepositoryById(input.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const branch = assertGitBranch(input.branch);
  const requiredApprovals = Math.min(10, Math.max(0, Math.round(input.requiredApprovals)));
  const existing = await getBranchRule(repo.id, branch);
  const id = existing?.id ?? newId();
  if (existing) {
    await sql(
      "update branch_rules set protect_pushes = $2, required_approvals = $3 where id = $1",
      [id, input.protectPushes, requiredApprovals],
    );
  } else {
    await sql(
      `insert into branch_rules (id, workspace_id, repository_id, branch, protect_pushes, required_approvals)
       values ($1,$2,$3,$4,$5,$6)`,
      [id, await currentWorkspaceId(), repo.id, branch, input.protectPushes, requiredApprovals],
    );
  }
  await writeProtectionFile(repo);
  return { id, repositoryId: repo.id, branch, protectPushes: input.protectPushes, requiredApprovals };
}

export async function installRepoGuards(repo: Repository): Promise<void> {
  const disk = repoDiskPath(repo.workspaceId, repo.name);
  const hooks = path.join(disk, "hooks");
  await mkdir(hooks, { recursive: true });
  const target = path.join(hooks, "pre-receive");
  await copyFile(path.join(process.cwd(), "scripts", "pre-receive-protect.sh"), target);
  await chmod(target, 0o755);
  await writeProtectionFile(repo);
}

export async function writeProtectionFile(repo: Repository): Promise<void> {
  const rules = await listBranchRules(repo.id);
  const branches = rules.filter((rule) => rule.protectPushes).map((rule) => rule.branch);
  const disk = repoDiskPath(repo.workspaceId, repo.name);
  await writeFile(path.join(disk, "gildline-protection.json"), JSON.stringify({ branches }, null, 2));
}

export async function mergeBranch(repo: Repository, source: string, target: string): Promise<string> {
  const sourceRef = assertGitRef(source, "Source");
  const targetBranch = assertGitBranch(target, "Target");
  const disk = repoDiskPath(repo.workspaceId, repo.name);
  const sourceSha = (await runGit(["--git-dir", disk, "rev-parse", "--verify", "--end-of-options", sourceRef])).trim();
  const targetSha = (await runGit(["--git-dir", disk, "rev-parse", "--verify", "--end-of-options", targetBranch])).trim();
  if (sourceSha === targetSha) return targetSha;
  const merged = (
    await runGit(["--git-dir", disk, "merge-tree", "--write-tree", targetSha, sourceSha]).catch((error: unknown) => {
      throw new InputError(error instanceof Error ? error.message : "The branches could not be merged");
    })
  )
    .trim()
    .split("\n")[0];
  if (!/^[0-9a-f]{40,64}$/.test(merged)) {
    throw new InputError("The branches have conflicting changes");
  }
  const commit = (
    await runGit([
      "--git-dir",
      disk,
      "-c",
      "user.name=Gildline",
      "-c",
      "user.email=gildline@local",
      "commit-tree",
      merged,
      "-p",
      targetSha,
      "-p",
      sourceSha,
      "-m",
      `Merge ${sourceRef} into ${targetBranch}`,
    ])
  ).trim();
  await runGit(["--git-dir", disk, "update-ref", "--end-of-options", `refs/heads/${targetBranch}`, commit, targetSha]);
  return commit;
}

function mapRule(row: Record<string, unknown>): BranchRule {
  return {
    id: String(row.id),
    repositoryId: String(row.repository_id),
    branch: String(row.branch),
    protectPushes: row.protect_pushes === true || row.protect_pushes === "t" || row.protect_pushes === "true",
    requiredApprovals: Number(row.required_approvals),
  };
}
