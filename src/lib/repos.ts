import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { currentActor, currentWorkspaceId } from "./actor";
import { dataRoot } from "./data-root";
import { iso, newId, sql } from "./db";
import { InputError } from "./validate";

export type Repository = {
  id: string;
  workspaceId: string;
  projectId: string | null;
  name: string;
  summary: string;
  defaultBranch: string;
  createdAt: string;
};

export type RepoCommit = {
  hash: string;
  shortHash: string;
  author: string;
  subject: string;
  committedAt: string;
};

export type RepoEntry = {
  mode: string;
  type: string;
  hash: string;
  name: string;
  size: string;
};

export function repoDiskPath(workspaceId: string, name: string): string {
  return path.join(dataRoot(), "repos", workspaceId, `${name}.git`);
}

function mapRepo(row: Record<string, unknown>): Repository {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    projectId: row.project_id ? String(row.project_id) : null,
    name: String(row.name),
    summary: String(row.summary ?? ""),
    defaultBranch: String(row.default_branch ?? "main"),
    createdAt: iso(row.created_at),
  };
}

export async function listRepositories(): Promise<Repository[]> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from repositories where workspace_id = $1 order by name",
    [workspaceId],
  );
  return rows.map(mapRepo);
}

export async function getRepository(name: string): Promise<Repository | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from repositories where workspace_id = $1 and name = $2",
    [workspaceId, name],
  );
  return rows[0] ? mapRepo(rows[0]) : null;
}

export async function getRepositoryById(id: string): Promise<Repository | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from repositories where workspace_id = $1 and id = $2",
    [workspaceId, id],
  );
  return rows[0] ? mapRepo(rows[0]) : null;
}

export async function createRepository(input: {
  name: string;
  summary: string;
  projectId: string | null;
}): Promise<Repository> {
  const actor = await currentActor();
  const name = input.name.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(name)) {
    throw new InputError("Repository name must use letters, numbers, dots, dashes, or underscores");
  }
  const existing = await getRepository(name);
  if (existing) throw new InputError("That repository name is already in use");
  const repo: Repository = {
    id: newId(),
    workspaceId: actor.workspaceId,
    projectId: input.projectId,
    name,
    summary: input.summary,
    defaultBranch: "main",
    createdAt: new Date().toISOString(),
  };
  const disk = repoDiskPath(actor.workspaceId, name);
  await mkdir(disk, { recursive: true });
  await runGit(["init", "--bare", disk]);
  await runGit(["--git-dir", disk, "symbolic-ref", "HEAD", "refs/heads/main"]);
  await runGit(["--git-dir", disk, "config", "http.receivepack", "true"]);
  const { installRepoGuards } = await import("./protect");
  await installRepoGuards({ ...repo, workspaceId: actor.workspaceId });
  await sql(
    `insert into repositories (id, workspace_id, project_id, name, summary, default_branch, created_at)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [repo.id, repo.workspaceId, repo.projectId, repo.name, repo.summary, repo.defaultBranch, repo.createdAt],
  );
  if (input.projectId) {
    await sql("update projects set repository_id = $2 where id = $1 and workspace_id = $3", [
      input.projectId,
      repo.id,
      actor.workspaceId,
    ]);
  }
  return repo;
}

export async function listBranches(repo: Repository): Promise<string[]> {
  const output = await runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "branch", "--format=%(refname:short)"]);
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function listCommits(repo: Repository, ref = "HEAD", limit = 30): Promise<RepoCommit[]> {
  try {
    const output = await runGit([
      "--git-dir",
      repoDiskPath(repo.workspaceId, repo.name),
      "log",
      ref,
      `-n${limit}`,
      "--format=%H%x09%h%x09%an%x09%s%x09%cI",
    ]);
    return output
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, author, subject, committedAt] = line.split("\t");
        return { hash, shortHash, author, subject, committedAt };
      });
  } catch {
    return [];
  }
}

export async function listTree(repo: Repository, ref: string, treePath = ""): Promise<RepoEntry[]> {
  const spec = treePath ? `${ref}:${treePath}` : ref;
  try {
    const output = await runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "ls-tree", "-l", spec]);
    return output
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\t(.+)$/);
        if (!match) return null;
        return { mode: match[1], type: match[2], hash: match[3], size: match[4], name: match[5] };
      })
      .filter((entry): entry is RepoEntry => Boolean(entry));
  } catch {
    return [];
  }
}

export async function readBlob(repo: Repository, ref: string, filePath: string): Promise<string> {
  return runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "show", `${ref}:${filePath}`]);
}

export async function objectKind(repo: Repository, ref: string, filePath: string): Promise<"blob" | "tree" | null> {
  try {
    const kind = (await runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "cat-file", "-t", `${ref}:${filePath}`])).trim();
    if (kind === "blob" || kind === "tree") return kind;
    return null;
  } catch {
    return null;
  }
}

export async function resolveCommit(repo: Repository, ref: string): Promise<string | null> {
  try {
    return (await runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "rev-parse", ref])).trim();
  } catch {
    return null;
  }
}

export function runGit(args: string[], cwd?: string, env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env: env ?? process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `git exited ${code}`));
    });
  });
}
