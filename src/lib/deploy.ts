import { cp, mkdir, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { currentActor, currentWorkspaceId } from "./actor";
import { dataRoot } from "./data-root";
import { newId, sql } from "./db";
import { getRepositoryById, repoDiskPath, resolveCommit, runGit } from "./repos";
import { getRun } from "./store";
import { InputError } from "./validate";

const ENVIRONMENTS = ["test", "live"] as const;

export function deployRoot(workspaceId: string, projectKey: string, environment: string): string {
  return path.join(dataRoot(), "deploys", workspaceId, projectKey, environment);
}

export async function deployRun(input: { runId: string; environment: string }): Promise<{ id: string; url: string }> {
  if (!ENVIRONMENTS.includes(input.environment as (typeof ENVIRONMENTS)[number])) {
    throw new InputError("Choose the test or live environment");
  }
  const run = await getRun(input.runId);
  if (!run) throw new InputError("Build not found");
  if (!run.executed || run.status !== "passed") throw new InputError("Deploy a build that Gildline ran and that passed");
  if (!run.repositoryId) throw new InputError("That build is not tied to a repository");
  const repo = await getRepositoryById(run.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const actor = await currentActor();
  const commit = (await resolveCommit(repo, run.commitLabel)) || run.commitLabel;
  const target = deployRoot(actor.workspaceId, run.projectKey, input.environment);
  await mkdir(target, { recursive: true });
  const artifact = path.join(dataRoot(), "artifacts", run.id);
  let log = "";
  try {
    await stat(artifact);
    await cp(artifact, target, { recursive: true });
    log = `Copied build files from ${run.id} into ${input.environment}.\n`;
  } catch {
    const work = path.join(dataRoot(), "deploys", "checkout", run.id);
    await mkdir(path.dirname(work), { recursive: true });
    await runGit(["clone", "--no-hardlinks", repoDiskPath(repo.workspaceId, repo.name), work]);
    await runGit(["-C", work, "checkout", "--detach", commit]);
    await cp(work, target, { recursive: true, filter: (source) => !source.split(path.sep).includes(".git") });
    log = `Checked out ${commit} into ${input.environment} because no saved build files were found.\n`;
  }
  const files = await readdir(target);
  log += `Environment now holds ${files.length} top-level entries.\n`;
  const configuredTarget = process.env.GILDLINE_DEPLOY_TARGET?.trim() ?? "";
  if (configuredTarget) remoteDestination(configuredTarget, actor.workspaceSlug, run.projectKey, input.environment);
  const remote = await copyToRemoteTarget(target, actor.workspaceSlug, run.projectKey, input.environment);
  log += remote.log;
  const id = newId();
  const url = `/releases/${actor.workspaceSlug}/${run.projectKey}/${input.environment}/`;
  const status = remote.ok ? "passed" : "failed";
  await sql(
    `insert into deployments
      (id, project_id, environment, status, deployed_at, workspace_id, run_id, repository_id, commit_sha, url, triggered_by, log_text)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, run.projectId, input.environment, status, new Date().toISOString(), actor.workspaceId, run.id, repo.id, commit, url, actor.email, log],
  );
  if (!remote.ok) throw new InputError(remote.log.trim());
  const { checkReleaseHealth } = await import("./release-health");
  await checkReleaseHealth(id);
  return { id, url };
}

function isInside(root: string, candidate: string): boolean {
  const base = path.resolve(root);
  const resolved = path.resolve(candidate);
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
}

async function copyToRemoteTarget(
  localRoot: string,
  workspaceSlug: string,
  projectKey: string,
  environment: string,
): Promise<{ ok: boolean; log: string }> {
  const configured = process.env.GILDLINE_DEPLOY_TARGET?.trim() ?? "";
  if (!configured) return { ok: true, log: "No remote deploy target is configured. The release stayed on this server.\n" };
  const destination = remoteDestination(configured, workspaceSlug, projectKey, environment);
  try {
    if (destination.kind === "file") {
      await mkdir(destination.path, { recursive: true });
      await cp(localRoot, destination.path, { recursive: true });
      return { ok: true, log: `Copied the release to ${destination.path}.\n` };
    }
    await copyOverSsh(localRoot, destination);
    return { ok: true, log: `Copied the release to ${destination.user}@${destination.host}:${destination.path}.\n` };
  } catch (error) {
    const detail = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 180) : "Remote copy failed";
    return {
      ok: false,
      log: `The local release was saved, and the remote copy failed: ${detail}. The deployment is marked failed.\n`,
    };
  }
}

function remoteDestination(configured: string, workspaceSlug: string, projectKey: string, environment: string) {
  if (configured.split(/[\\/]/).includes("..")) {
    throw new InputError("GILDLINE_DEPLOY_TARGET must be an absolute ssh:// or file path");
  }
  const suffix = path.posix.join(workspaceSlug, projectKey, environment);
  if (configured.startsWith("ssh://")) {
    const parsed = new URL(configured);
    const remotePath = path.posix.join(parsed.pathname || "/", suffix);
    if (!parsed.username || !parsed.hostname || !remotePath.startsWith("/")) {
      throw new InputError("GILDLINE_DEPLOY_TARGET must be an absolute ssh:// or file path");
    }
    return { kind: "ssh" as const, user: decodeURIComponent(parsed.username), host: parsed.hostname, path: remotePath };
  }
  const root = configured.startsWith("file:") ? configured.slice("file:".length) : configured;
  if (!path.isAbsolute(root)) throw new InputError("GILDLINE_DEPLOY_TARGET must be an absolute ssh:// or file path");
  return { kind: "file" as const, path: path.join(root, workspaceSlug, projectKey, environment) };
}

async function copyOverSsh(
  localRoot: string,
  destination: { user: string; host: string; path: string },
): Promise<void> {
  const { spawn } = await import("node:child_process");
  const key = process.env.GILDLINE_DEPLOY_SSH_KEY?.trim() ?? "";
  const ssh = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes"];
  if (key) ssh.push("-i", key);
  ssh.push(`${destination.user}@${destination.host}`, `mkdir -p ${shellQuote(destination.path)} && tar -C ${shellQuote(destination.path)} -xf -`);
  await new Promise<void>((resolve, reject) => {
    const tar = spawn("tar", ["-C", localRoot, "-cf", "-", "."]);
    const remote = spawn(/* turbopackIgnore: true */ ssh[0], ssh.slice(1), { stdio: ["pipe", "ignore", "pipe"] });
    tar.stdout.pipe(remote.stdin);
    let stderr = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        tar.kill();
        remote.kill();
        reject(error);
      } else {
        resolve();
      }
    };
    const timer = setTimeout(() => finish(new Error("The remote copy timed out")), 60_000);
    remote.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    remote.on("close", (code) => {
      if (code === 0) finish();
      else finish(new Error(stderr.trim() || "Remote copy failed"));
    });
    tar.on("close", (code) => {
      if (code !== 0) finish(new Error("The local release could not be packed for the remote copy"));
    });
    tar.on("error", (error) => finish(error));
    remote.on("error", (error) => finish(error));
  });
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export async function readDeployedFile(workspaceId: string, projectKey: string, environment: string, filePath: string): Promise<{ body: Buffer; type: string } | null> {
  const root = deployRoot(workspaceId, projectKey, environment);
  const resolved = path.resolve(root, filePath || "index.html");
  if (!isInside(root, resolved)) return null;
  try {
    const info = await stat(resolved);
    const target = info.isDirectory() ? path.join(resolved, "index.html") : resolved;
    const body = await readFile(target);
    return { body, type: contentType(target) };
  } catch {
    return null;
  }
}

function contentType(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".json")) return "application/json";
  if (file.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

export async function workspaceIdForSlug(slug: string): Promise<string | null> {
  const rows = await sql<{ id: string }>("select id from workspaces where slug = $1", [slug]);
  return rows[0]?.id ?? null;
}

export { currentWorkspaceId };
