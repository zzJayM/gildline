import { currentWorkspaceId } from "./actor";
import { iso, newId, num, sql } from "./db";
import { InputError } from "./validate";

export type ReleaseCheck = {
  deploymentId: string;
  status: "worse" | "steady" | "better" | "incomplete";
  summary: string;
  beforeErrorRate: number | null;
  afterErrorRate: number | null;
  beforeLatencyMs: number | null;
  afterLatencyMs: number | null;
  beforeSamples: number;
  afterSamples: number;
  checkedAt: string;
};

const WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_SAMPLES = 2;

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function mapCheck(row: Record<string, unknown>): ReleaseCheck {
  return {
    deploymentId: String(row.deployment_id),
    status: row.status as ReleaseCheck["status"],
    summary: String(row.summary),
    beforeErrorRate: row.before_error_rate === null || row.before_error_rate === undefined ? null : num(row.before_error_rate),
    afterErrorRate: row.after_error_rate === null || row.after_error_rate === undefined ? null : num(row.after_error_rate),
    beforeLatencyMs: row.before_latency_ms === null || row.before_latency_ms === undefined ? null : num(row.before_latency_ms),
    afterLatencyMs: row.after_latency_ms === null || row.after_latency_ms === undefined ? null : num(row.after_latency_ms),
    beforeSamples: num(row.before_samples),
    afterSamples: num(row.after_samples),
    checkedAt: iso(row.checked_at),
  };
}

export async function getReleaseCheck(deploymentId: string): Promise<ReleaseCheck | null> {
  const rows = await sql<Record<string, unknown>>(
    "select * from release_checks where workspace_id = $1 and deployment_id = $2",
    [await currentWorkspaceId(), deploymentId],
  );
  return rows[0] ? mapCheck(rows[0]) : null;
}

export async function listReleaseChecks(): Promise<ReleaseCheck[]> {
  const rows = await sql<Record<string, unknown>>(
    "select * from release_checks where workspace_id = $1 order by checked_at desc",
    [await currentWorkspaceId()],
  );
  return rows.map(mapCheck);
}

async function metricValues(projectId: string, name: string, from: Date, to: Date): Promise<number[]> {
  const rows = await sql<{ value: number }>(
    `select value from metric_points
     where workspace_id = $1 and project_id = $2 and name = $3 and recorded_at >= $4 and recorded_at < $5
     order by recorded_at`,
    [await currentWorkspaceId(), projectId, name, from.toISOString(), to.toISOString()],
  );
  return rows.map((row) => num(row.value));
}

export async function checkReleaseHealth(deploymentId: string): Promise<ReleaseCheck> {
  const workspaceId = await currentWorkspaceId();
  const deployments = await sql<Record<string, unknown>>(
    "select * from deployments where workspace_id = $1 and id = $2",
    [workspaceId, deploymentId],
  );
  const deployment = deployments[0];
  if (!deployment) throw new InputError("Release not found");

  const deployedAt = new Date(iso(deployment.deployed_at));
  const beforeStart = new Date(deployedAt.getTime() - WINDOW_MS);
  const afterEnd = new Date(Math.min(Date.now(), deployedAt.getTime() + WINDOW_MS));
  const projectId = String(deployment.project_id);

  const beforeErrors = await metricValues(projectId, "error_rate", beforeStart, deployedAt);
  const afterErrors = await metricValues(projectId, "error_rate", deployedAt, afterEnd);
  const beforeLatency = await metricValues(projectId, "latency_ms", beforeStart, deployedAt);
  const afterLatency = await metricValues(projectId, "latency_ms", deployedAt, afterEnd);
  const beforeSamples = beforeErrors.length + beforeLatency.length;
  const afterSamples = afterErrors.length + afterLatency.length;

  let status: ReleaseCheck["status"] = "incomplete";
  let summary = "The check could not be completed because there is not enough monitoring data before and after this release.";
  const beforeErrorRate = average(beforeErrors);
  const afterErrorRate = average(afterErrors);
  const beforeLatencyMs = average(beforeLatency);
  const afterLatencyMs = average(afterLatency);

  if (beforeErrors.length >= MIN_SAMPLES && afterErrors.length >= MIN_SAMPLES && beforeLatency.length >= MIN_SAMPLES && afterLatency.length >= MIN_SAMPLES) {
    const errorWorse = (afterErrorRate ?? 0) > (beforeErrorRate ?? 0) + 0.01;
    const latencyWorse =
      (afterLatencyMs ?? 0) > (beforeLatencyMs ?? 0) * 1.2 && (afterLatencyMs ?? 0) > (beforeLatencyMs ?? 0) + 40;
    const errorBetter = (afterErrorRate ?? 0) + 0.005 < (beforeErrorRate ?? 0);
    const latencyBetter = (afterLatencyMs ?? 0) + 20 < (beforeLatencyMs ?? 0);
    if (errorWorse || latencyWorse) {
      status = "worse";
      summary = "This release made the service worse. Errors or response times rose after the deploy.";
    } else if (errorBetter || latencyBetter) {
      status = "better";
      summary = "Errors or response times improved after this release.";
    } else {
      status = "steady";
      summary = "Errors and response times stayed close to the readings from before this release.";
    }
  }

  const checkedAt = new Date().toISOString();
  await sql("delete from release_checks where workspace_id = $1 and deployment_id = $2", [workspaceId, deploymentId]);
  await sql(
    `insert into release_checks
      (id, workspace_id, deployment_id, status, summary, before_error_rate, after_error_rate, before_latency_ms, after_latency_ms, before_samples, after_samples, checked_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      newId(),
      workspaceId,
      deploymentId,
      status,
      summary,
      beforeErrorRate,
      afterErrorRate,
      beforeLatencyMs,
      afterLatencyMs,
      beforeSamples,
      afterSamples,
      checkedAt,
    ],
  );
  const stored = await getReleaseCheck(deploymentId);
  if (!stored) throw new Error("Release check was not stored");
  return stored;
}

export async function ensureReleaseCheck(deploymentId: string): Promise<ReleaseCheck> {
  return (await getReleaseCheck(deploymentId)) ?? checkReleaseHealth(deploymentId);
}
