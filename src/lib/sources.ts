import pg from "pg";
import { currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { InputError } from "./validate";

export type DataSource = {
  id: string;
  name: string;
  kind: "prometheus" | "postgres" | "cloud";
  endpoint: string;
  databaseName: string;
  username: string;
  connected: boolean;
  status: string;
  createdAt: string;
};

export async function listSources(): Promise<DataSource[]> {
  const rows = await sql<Record<string, unknown>>("select * from data_sources where workspace_id = $1 order by name", [
    await currentWorkspaceId(),
  ]);
  return rows.map(mapSource);
}

export async function saveSource(input: {
  name: string;
  kind: "prometheus" | "postgres" | "cloud";
  endpoint: string;
  secret: string;
  databaseName: string;
  username: string;
}): Promise<DataSource> {
  const name = input.name.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) throw new InputError("Source name is not valid");
  if (input.endpoint.trim()) {
    const { assertSafeHost, assertSafeHttpUrl } = await import("./outbound");
    if (input.kind === "postgres") await assertSafeHost(input.endpoint.trim(), "PostgreSQL source");
    else await assertSafeHttpUrl(input.endpoint.trim(), "Data source");
  }
  const workspaceId = await currentWorkspaceId();
  const existing = await sql<{ id: string; secret: string; endpoint: string }>(
    "select id, secret, endpoint from data_sources where workspace_id = $1 and name = $2",
    [workspaceId, name],
  );
  const endpoint = normalizeEndpoint(input.endpoint);
  const endpointChanged = Boolean(existing[0] && normalizeEndpoint(existing[0].endpoint) !== endpoint);
  const secret = input.secret || (endpointChanged ? "" : existing[0]?.secret || "");
  const id = existing[0]?.id ?? newId();
  if (existing[0]) {
    await sql(
      "update data_sources set kind = $2, endpoint = $3, secret = $4, database_name = $5, username = $6 where id = $1",
      [id, input.kind, endpoint, secret, input.databaseName.trim(), input.username.trim()],
    );
  } else {
    await sql(
      `insert into data_sources (id, workspace_id, name, kind, endpoint, secret, database_name, username, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, workspaceId, name, input.kind, endpoint, secret, input.databaseName.trim(), input.username.trim(), new Date().toISOString()],
    );
  }
  const rows = await sql<Record<string, unknown>>("select * from data_sources where id = $1", [id]);
  return mapSource(rows[0]);
}

export async function querySource(name: string, query: string): Promise<{ status: string; columns: string[]; rows: string[][] }> {
  const source = await loadSource(name);
  if (!source) throw new InputError("Data source not found");
  if (!source.endpoint) {
    return { status: "Not connected. Add an address before querying this source.", columns: [], rows: [] };
  }
  if (source.kind === "prometheus") return queryPrometheus(source.endpoint, query);
  if (source.kind === "postgres") return queryPostgres(source, query);
  return queryCloud(source, query);
}

async function queryPrometheus(endpoint: string, query: string): Promise<{ status: string; columns: string[]; rows: string[][] }> {
  const { safeHttpFetch } = await import("./outbound");
  const url = new URL("/api/v1/query", endpoint.endsWith("/") ? endpoint : `${endpoint}/`);
  url.searchParams.set("query", query || "up");
  const response = await safeHttpFetch(url.toString(), "Prometheus source", { timeoutMs: 5000 }).catch(() => null);
  if (!response || !response.ok) {
    return { status: "Prometheus did not answer. The source is configured but the query did not run.", columns: [], rows: [] };
  }
  const body = (await response.json()) as {
    status?: string;
    data?: { result?: Array<{ metric?: Record<string, string>; value?: [number, string] }> };
  };
  const rows = (body.data?.result ?? []).map((item) => [
    JSON.stringify(item.metric ?? {}),
    item.value?.[1] ?? "",
  ]);
  return { status: body.status === "success" ? "Queried Prometheus." : "Prometheus returned an error.", columns: ["metric", "value"], rows };
}

async function queryPostgres(
  source: { endpoint: string; secret: string; databaseName: string; username: string },
  query: string,
): Promise<{ status: string; columns: string[]; rows: string[][] }> {
  const trimmed = query.trim();
  if (!/^select\b/i.test(trimmed) || trimmed.includes(";")) {
    throw new InputError("PostgreSQL sources accept a single SELECT statement");
  }
  const { pinnedAddress } = await import("./outbound");
  const host = await pinnedAddress(source.endpoint, "PostgreSQL source");
  const client = new pg.Client({
    host,
    database: source.databaseName || "postgres",
    user: source.username || "postgres",
    password: source.secret,
    connectionTimeoutMillis: 4000,
    statement_timeout: POSTGRES_QUERY_TIMEOUT_MS,
    query_timeout: POSTGRES_QUERY_TIMEOUT_MS,
  });
  try {
    await client.connect();
    await client.query("begin transaction read only");
    try {
      await client.query(`set local statement_timeout = ${POSTGRES_QUERY_TIMEOUT_MS}`);
      const result = await client.query(`select * from (${trimmed}) as gildline_query limit ${POSTGRES_ROW_LIMIT}`);
      return {
        status: "Queried PostgreSQL.",
        columns: result.fields.map((field) => field.name),
        rows: result.rows.map((row) => result.fields.map((field) => String(row[field.name] ?? ""))),
      };
    } finally {
      await client.query("rollback").catch(() => undefined);
    }
  } catch (error) {
    return {
      status: `PostgreSQL query did not run: ${error instanceof Error ? error.message : "connection failed"}`,
      columns: [],
      rows: [],
    };
  } finally {
    await client.end().catch(() => undefined);
  }
}

export const POSTGRES_QUERY_TIMEOUT_MS = 5000;
export const POSTGRES_ROW_LIMIT = 500;

function normalizeEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, "");
}

async function queryCloud(
  source: { endpoint: string; secret: string },
  query: string,
): Promise<{ status: string; columns: string[]; rows: string[][] }> {
  if (!source.secret) {
    return { status: "Not connected. This cloud source has no credential saved.", columns: [], rows: [] };
  }
  const { safeHttpFetch } = await import("./outbound");
  const url = new URL(source.endpoint);
  if (query) url.searchParams.set("query", query);
  const response = await safeHttpFetch(url.toString(), "Cloud source", {
    headers: { authorization: `Bearer ${source.secret}` },
    timeoutMs: 5000,
  }).catch(() => null);
  if (!response || !response.ok) {
    return { status: "The cloud source did not answer. No cloud data was read.", columns: [], rows: [] };
  }
  const body = (await response.json()) as { rows?: Array<Record<string, unknown>> };
  const records = body.rows ?? [];
  const columns = records[0] ? Object.keys(records[0]) : [];
  return {
    status: "Queried the cloud source.",
    columns,
    rows: records.map((record) => columns.map((column) => String(record[column] ?? ""))),
  };
}

async function loadSource(name: string) {
  const rows = await sql<Record<string, unknown>>(
    "select * from data_sources where workspace_id = $1 and name = $2",
    [await currentWorkspaceId(), name],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    kind: String(row.kind),
    endpoint: String(row.endpoint ?? ""),
    secret: String(row.secret ?? ""),
    databaseName: String(row.database_name ?? ""),
    username: String(row.username ?? ""),
  };
}

function mapSource(row: Record<string, unknown>): DataSource {
  const endpoint = String(row.endpoint ?? "");
  const secret = String(row.secret ?? "");
  const kind = row.kind === "postgres" || row.kind === "cloud" ? row.kind : "prometheus";
  const connected = kind === "cloud" ? Boolean(endpoint && secret) : Boolean(endpoint);
  return {
    id: String(row.id),
    name: String(row.name),
    kind,
    endpoint,
    databaseName: String(row.database_name ?? ""),
    username: String(row.username ?? ""),
    connected,
    status: connected ? "Configured" : "Not connected",
    createdAt: iso(row.created_at),
  };
}
