import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { copyReleaseTree } from "./copy-tree";
import { dataRoot } from "./data-root";
import { currentWorkspaceId, runWithActor } from "./actor";
import { actorForUser } from "./accounts";
import { newId, sql } from "./db";
import { assertGitRef } from "./git-ref";
import { getRepositoryById, repoDiskPath, resolveCommit, type Repository } from "./repos";
import { RateLimitError } from "./rate-limit";
import { evaluateAlerts } from "./store";
import { InputError } from "./validate";

const MAX_LOG = 200_000;
const BUILD_WINDOW_MS = 15 * 60 * 1000;
const BUILD_START_LIMIT = 10;
const BUILD_RUNNING_LIMIT = 4;
const BUILD_QUEUE_LIMIT = 8;
const BUILD_RUNNING_GRACE_MS = 10 * 60 * 1000;
const queue: Array<() => Promise<void>> = [];
let running = false;

export type BuildDefinition = {
  id: string;
  repositoryId: string;
  steps: string;
  timeoutSeconds: number;
  allowNetwork: boolean;
};

export async function getBuildDefinition(repositoryId: string): Promise<BuildDefinition | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from build_definitions where workspace_id = $1 and repository_id = $2",
    [workspaceId, repositoryId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    repositoryId: String(row.repository_id),
    steps: String(row.steps),
    timeoutSeconds: Number(row.timeout_seconds),
    allowNetwork: Boolean(row.allow_network),
  };
}

export async function saveBuildDefinition(input: {
  repositoryId: string;
  steps: string;
  timeoutSeconds: number;
  allowNetwork: boolean;
}): Promise<BuildDefinition> {
  const workspaceId = await currentWorkspaceId();
  const repo = await getRepositoryById(input.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const steps = input.steps.trim();
  if (!steps) throw new InputError("Add at least one build step");
  const timeoutSeconds = Math.min(300, Math.max(10, Math.round(input.timeoutSeconds || 60)));
  // Builds run without the host network or the host filesystem. A saved request cannot open either.
  const allowNetwork = false;
  const existing = await getBuildDefinition(repo.id);
  const now = new Date().toISOString();
  if (existing) {
    await sql(
      "update build_definitions set steps = $2, timeout_seconds = $3, allow_network = $4, updated_at = $5 where id = $1",
      [existing.id, steps, timeoutSeconds, allowNetwork, now],
    );
    return { ...existing, steps, timeoutSeconds, allowNetwork };
  }
  const id = newId();
  await sql(
    `insert into build_definitions (id, workspace_id, repository_id, steps, timeout_seconds, allow_network, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [id, workspaceId, repo.id, steps, timeoutSeconds, allowNetwork, now],
  );
  return { id, repositoryId: repo.id, steps, timeoutSeconds, allowNetwork };
}

export async function enqueueBuild(input: {
  repository: Repository;
  ref: string;
  triggeredBy: string;
}): Promise<string> {
  const definition = await getBuildDefinition(input.repository.id);
  if (!definition) throw new InputError("Save build steps before starting a build");
  const ref = assertGitRef(input.ref);
  const commit = await resolveCommit(input.repository, ref);
  if (!commit || !/^[0-9a-f]{40,64}$/.test(commit)) throw new InputError("Push a commit before starting a build");
  const runId = newId();
  const startedAt = new Date().toISOString();
  const projectId = input.repository.projectId;
  if (!projectId) throw new InputError("Connect this repository to a project before building");
  await assertBuildAllowed(input.repository.workspaceId);
  await sql(
    `insert into pipeline_runs
      (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id, log_text, repository_id, executed)
     values ($1,$2,$3,'running',$4,0,$5,$6,$7,$8,$9,$10,true)`,
    [
      runId,
      projectId,
      `build ${input.repository.name}`,
      startedAt,
      ref,
      commit.slice(0, 12),
      input.triggeredBy,
      input.repository.workspaceId,
      "Build queued.\n",
      input.repository.id,
    ],
  );
  queue.push(() => executeBuild(runId, input.repository, commit, definition, startedAt));
  void pump();
  return runId;
}

async function assertBuildAllowed(workspaceId: string): Promise<void> {
  if (queue.length >= BUILD_QUEUE_LIMIT) {
    throw new RateLimitError("Too many builds are waiting. Try again in a few minutes.");
  }
  const windowStart = new Date(Date.now() - BUILD_WINDOW_MS).toISOString();
  const started = await sql<{ count: string | number }>(
    `select count(*)::int as count from pipeline_runs
     where workspace_id = $1 and executed = true and started_at >= $2`,
    [workspaceId, windowStart],
  );
  if (Number(started[0]?.count ?? 0) >= BUILD_START_LIMIT) {
    throw new RateLimitError("This workshop has started too many builds. Wait a few minutes and try again.");
  }
  const runningSince = new Date(Date.now() - BUILD_RUNNING_GRACE_MS).toISOString();
  const active = await sql<{ count: string | number }>(
    `select count(*)::int as count from pipeline_runs
     where workspace_id = $1 and executed = true and status = 'running' and started_at >= $2`,
    [workspaceId, runningSince],
  );
  if (Number(active[0]?.count ?? 0) >= BUILD_RUNNING_LIMIT) {
    throw new RateLimitError("This workshop already has builds running. Wait for one to finish.");
  }
}

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift();
    if (job) await job();
  }
  running = false;
}

async function executeBuild(
  runId: string,
  repository: Repository,
  commit: string,
  definition: BuildDefinition,
  startedAt: string,
): Promise<void> {
  const work = await mkdtemp(path.join(tmpdir(), "gildline-build-"));
  let log = `Checking out ${commit}\n`;
  try {
    await runHost("git", ["clone", "--no-hardlinks", repoDiskPath(repository.workspaceId, repository.name), work]);
    if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new InputError("The build commit is not valid");
    await runHost("git", ["-C", work, "checkout", "--detach", commit]);
    const script = path.join(process.cwd(), "scripts", "sandbox-build.sh");
    const result = await runSandbox(script, work, definition);
    log += result.output;
    const status = result.code === 0 ? "passed" : "failed";
    if (status === "passed") {
      const artifact = path.join(dataRoot(), "artifacts", runId);
      await copyReleaseTree(work, artifact);
      log += "Saved the build files for a later deploy.\n";
    }
    await finishRun(runId, status, startedAt, log);
  } catch (error) {
    log += `${error instanceof Error ? error.message : "Build failed"}\n`;
    await finishRun(runId, "failed", startedAt, log);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function finishRun(runId: string, status: string, startedAt: string, log: string): Promise<void> {
  const duration = Math.max(0, Date.now() - new Date(startedAt).getTime());
  await sql("update pipeline_runs set status = $2, duration_ms = $3, log_text = $4 where id = $1", [
    runId,
    status,
    duration,
    log.slice(-MAX_LOG),
  ]);
  const runs = await sql<{ workspace_id: string }>("select workspace_id from pipeline_runs where id = $1", [runId]);
  const workspaceId = runs[0]?.workspace_id;
  if (!workspaceId) return;
  const members = await sql<{ user_id: string }>(
    "select user_id from workspace_members where workspace_id = $1 order by created_at limit 1",
    [workspaceId],
  );
  if (!members[0]) return;
  const actor = await actorForUser(members[0].user_id, workspaceId);
  await runWithActor(actor, async () => {
    await evaluateAlerts();
  });
}

function runSandbox(
  script: string,
  work: string,
  definition: BuildDefinition,
): Promise<{ code: number; output: string }> {
  const steps = definition.steps
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" && ");
  return new Promise((resolve) => {
    const child = spawn("bash", [script, work, String(definition.timeoutSeconds), "0", steps], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const append = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > MAX_LOG) output = output.slice(-MAX_LOG);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
    child.on("error", (error) => resolve({ code: 1, output: `${output}${error.message}\n` }));
  });
}

function runHost(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${command} failed`));
    });
  });
}

export async function waitForBuild(runId: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rows = await sql<{ status: string }>("select status from pipeline_runs where id = $1", [runId]);
    if (rows[0] && rows[0].status !== "running") return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
