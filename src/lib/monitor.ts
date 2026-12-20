import { currentWorkspaceId, runWithActor, type Actor } from "./actor";
import { actorForUser } from "./accounts";
import { iso, newId, sql } from "./db";
import { digestToken, newToken } from "./password";
import { assertAgentReportAllowed } from "./rate-limit";
import { evaluateAlerts } from "./store";
import { EVENT_LEVELS } from "./types";
import { InputError, requireEnum } from "./validate";

const MAX_AGENT_LOGS = 100;
const MAX_AGENT_MESSAGE = 1000;

export type Monitor = {
  id: string;
  projectId: string;
  serviceId: string | null;
  name: string;
  kind: "http" | "agent";
  url: string;
  intervalSeconds: number;
  lastSeenAt: string | null;
  lastStatus: string;
  lastLatencyMs: number | null;
  lastCpu: number | null;
  lastMemory: number | null;
  lastDisk: number | null;
  stale: boolean;
  createdAt: string;
};

const STALE_MS = 2 * 60 * 1000;
let loopStarted = false;

function mapMonitor(row: Record<string, unknown>): Monitor {
  const lastSeenAt = row.last_seen_at ? iso(row.last_seen_at) : null;
  const stale = !lastSeenAt || Date.now() - new Date(lastSeenAt).getTime() > STALE_MS;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    serviceId: row.service_id ? String(row.service_id) : null,
    name: String(row.name),
    kind: row.kind === "agent" ? "agent" : "http",
    url: String(row.url ?? ""),
    intervalSeconds: Number(row.interval_seconds ?? 30),
    lastSeenAt,
    lastStatus: String(row.last_status ?? "unknown"),
    lastLatencyMs: row.last_latency_ms === null || row.last_latency_ms === undefined ? null : Number(row.last_latency_ms),
    lastCpu: row.last_cpu === null || row.last_cpu === undefined ? null : Number(row.last_cpu),
    lastMemory: row.last_memory === null || row.last_memory === undefined ? null : Number(row.last_memory),
    lastDisk: row.last_disk === null || row.last_disk === undefined ? null : Number(row.last_disk),
    stale,
    createdAt: iso(row.created_at),
  };
}

export async function listMonitors(): Promise<Monitor[]> {
  const workspaceId = await currentWorkspaceId();
  await markStaleServices(workspaceId);
  const rows = await sql<Record<string, unknown>>(
    "select * from monitors where workspace_id = $1 order by name",
    [workspaceId],
  );
  return rows.map(mapMonitor);
}

export async function createMonitor(input: {
  projectId: string;
  name: string;
  kind: "http" | "agent";
  url: string;
}): Promise<{ monitor: Monitor; token?: string }> {
  const workspaceId = await currentWorkspaceId();
  const serviceId = newId();
  const now = new Date().toISOString();
  await sql(
    `insert into services (id, project_id, name, status, latency_ms, error_rate, checked_at, workspace_id, last_source, stale)
     values ($1,$2,$3,'down',0,1,$4,$5,$6,true)`,
    [serviceId, input.projectId, input.name, now, workspaceId, input.kind],
  );
  const token = input.kind === "agent" ? newToken() : "";
  const monitorId = newId();
  await sql(
    `insert into monitors
      (id, workspace_id, project_id, service_id, name, kind, url, token_hash, interval_seconds, last_status, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,30,'unknown',$9)`,
    [
      monitorId,
      workspaceId,
      input.projectId,
      serviceId,
      input.name,
      input.kind,
      input.url,
      token ? digestToken(token) : "",
      now,
    ],
  );
  const monitor = (await listMonitors()).find((item) => item.id === monitorId);
  if (!monitor) throw new Error("Monitor was not stored");
  return { monitor, token: token || undefined };
}

export async function recordAgentReport(token: string, report: {
  cpu: number;
  memory: number;
  disk: number;
  logs?: Array<{ level: string; message: string }>;
}): Promise<void> {
  const rows = await sql<Record<string, unknown>>("select * from monitors where token_hash = $1 and kind = 'agent'", [
    digestToken(token),
  ]);
  const row = rows[0];
  if (!row) throw new InputError("Monitor token is not valid");
  const logs = readAgentLogs(report.logs);
  await assertAgentReportAllowed(String(row.id));
  const now = new Date().toISOString();
  const cpu = clampPercent(report.cpu);
  const memory = clampPercent(report.memory);
  const disk = clampPercent(report.disk);
  const status = cpu > 90 || memory > 90 || disk > 90 ? "degraded" : "healthy";
  await sql(
    `update monitors
     set last_seen_at = $2, last_status = $3, last_cpu = $4, last_memory = $5, last_disk = $6
     where id = $1`,
    [row.id, now, status, cpu, memory, disk],
  );
  if (row.service_id) {
    await sql(
      "update services set status = $2, checked_at = $3, last_source = 'agent', stale = false, latency_ms = $4, error_rate = $5 where id = $1",
      [row.service_id, status, now, Math.round(cpu), status === "healthy" ? 0 : 0.03],
    );
  }
  await sql(
    "insert into metric_points (id, project_id, service_id, name, value, recorded_at, workspace_id) values ($1,$2,$3,'cpu',$4,$5,$6)",
    [newId(), row.project_id, row.service_id, cpu, now, row.workspace_id],
  );
  for (const entry of logs) {
    await sql(
      `insert into events (id, project_id, service_id, level, message, source, recorded_at, workspace_id)
       values ($1,$2,$3,$4,$5,'agent',$6,$7)`,
      [newId(), row.project_id, row.service_id, entry.level, entry.message, now, row.workspace_id],
    );
  }
  await withWorkspaceActor(String(row.workspace_id), () => evaluateAlerts());
}

export async function runHttpChecks(workspaceId?: string): Promise<void> {
  const { ready } = await import("./store");
  await ready();
  const rows = workspaceId
    ? await sql<Record<string, unknown>>("select * from monitors where kind = 'http' and workspace_id = $1", [workspaceId])
    : await sql<Record<string, unknown>>("select * from monitors where kind = 'http'");
  for (const row of rows) {
    const started = Date.now();
    let ok = false;
    let latency = 0;
    try {
      const { safeHttpFetch } = await import("./outbound");
      const response = await safeHttpFetch(String(row.url), "HTTP check", { timeoutMs: 5000 });
      latency = Date.now() - started;
      ok = response.status >= 200 && response.status < 400;
    } catch {
      latency = Date.now() - started;
      ok = false;
    }
    const now = new Date().toISOString();
    const status = ok ? "healthy" : "down";
    await sql(
      "update monitors set last_seen_at = $2, last_status = $3, last_latency_ms = $4 where id = $1",
      [row.id, now, status, latency],
    );
    if (row.service_id) {
      await sql(
        "update services set status = $2, latency_ms = $3, error_rate = $4, checked_at = $5, last_source = 'http', stale = false where id = $1",
        [row.service_id, status, latency, ok ? 0 : 1, now],
      );
    }
    await sql(
      "insert into metric_points (id, project_id, service_id, name, value, recorded_at, workspace_id) values ($1,$2,$3,'latency_ms',$4,$5,$6)",
      [newId(), row.project_id, row.service_id, latency, now, row.workspace_id],
    );
    await withWorkspaceActor(String(row.workspace_id), () => evaluateAlerts());
  }
  const workspaces = workspaceId
    ? [{ workspace_id: workspaceId }]
    : await sql<{ workspace_id: string }>("select distinct workspace_id from monitors");
  for (const workspace of workspaces) {
    await markStaleServices(workspace.workspace_id);
  }
}

function readAgentLogs(logs: Array<{ level: string; message: string }> | undefined): Array<{ level: string; message: string }> {
  const entries = logs ?? [];
  if (entries.length > MAX_AGENT_LOGS) {
    throw new InputError("An agent report can include at most 100 log entries");
  }
  return entries.map((entry) => {
    const level = requireEnum(entry.level || "info", EVENT_LEVELS, "Log level");
    if (typeof entry.message !== "string") throw new InputError("Log message must be text");
    if (entry.message.length > MAX_AGENT_MESSAGE) throw new InputError("Log message is too long");
    return { level, message: entry.message };
  });
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

async function markStaleServices(workspaceId: string): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_MS).toISOString();
  await sql(
    `update services set stale = true
     where workspace_id = $1 and last_source in ('http', 'agent') and checked_at < $2`,
    [workspaceId, cutoff],
  );
}

async function withWorkspaceActor(workspaceId: string, fn: () => Promise<unknown>): Promise<void> {
  const members = await sql<{ user_id: string }>(
    "select user_id from workspace_members where workspace_id = $1 order by created_at limit 1",
    [workspaceId],
  );
  if (!members[0]) return;
  const actor: Actor = await actorForUser(members[0].user_id, workspaceId);
  await runWithActor(actor, async () => {
    await fn();
  });
}

export function startMonitorLoop(): void {
  if (loopStarted) return;
  loopStarted = true;
  const tick = () => {
    void runHttpChecks().catch((error) => console.error(error));
  };
  tick();
  setInterval(tick, 30000);
}
