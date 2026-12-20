import { currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { InputError } from "./validate";

export type Span = {
  spanId: string;
  parentSpanId: string | null;
  service: string;
  name: string;
  startedAt: string;
  durationMs: number;
  status: string;
};

export type TraceSummary = {
  traceId: string;
  rootName: string;
  startedAt: string;
  durationMs: number;
  status: string;
  spanCount: number;
};

export async function recordTrace(input: {
  traceId: string;
  spans: Array<{
    spanId: string;
    parentSpanId?: string | null;
    service: string;
    name: string;
    startedAt: string;
    durationMs: number;
    status?: string;
  }>;
}): Promise<TraceSummary> {
  if (!input.traceId || input.spans.length === 0) throw new InputError("A trace needs an id and at least one span");
  const workspaceId = await currentWorkspaceId();
  const started = input.spans.map((span) => new Date(span.startedAt).getTime());
  const start = Math.min(...started);
  const end = Math.max(...input.spans.map((span) => new Date(span.startedAt).getTime() + span.durationMs));
  const root = input.spans.find((span) => !span.parentSpanId) ?? input.spans[0];
  const status = input.spans.some((span) => span.status === "error") ? "error" : "ok";
  await sql("delete from spans where workspace_id = $1 and trace_id = $2", [workspaceId, input.traceId]);
  await sql("delete from traces where workspace_id = $1 and trace_id = $2", [workspaceId, input.traceId]);
  await sql(
    `insert into traces (id, workspace_id, trace_id, root_name, started_at, duration_ms, status)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [newId(), workspaceId, input.traceId, root.name, new Date(start).toISOString(), Math.max(0, end - start), status],
  );
  for (const span of input.spans) {
    await sql(
      `insert into spans (id, workspace_id, trace_id, span_id, parent_span_id, service, name, started_at, duration_ms, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        newId(),
        workspaceId,
        input.traceId,
        span.spanId,
        span.parentSpanId ?? null,
        span.service,
        span.name,
        span.startedAt,
        span.durationMs,
        span.status ?? "ok",
      ],
    );
  }
  return {
    traceId: input.traceId,
    rootName: root.name,
    startedAt: new Date(start).toISOString(),
    durationMs: Math.max(0, end - start),
    status,
    spanCount: input.spans.length,
  };
}

export async function listTraces(): Promise<TraceSummary[]> {
  const rows = await sql<Record<string, unknown>>(
    `select t.*, (select count(*) from spans s where s.workspace_id = t.workspace_id and s.trace_id = t.trace_id) as span_count
     from traces t where t.workspace_id = $1 order by t.started_at desc limit 40`,
    [await currentWorkspaceId()],
  );
  return rows.map((row) => ({
    traceId: String(row.trace_id),
    rootName: String(row.root_name),
    startedAt: iso(row.started_at),
    durationMs: Number(row.duration_ms),
    status: String(row.status),
    spanCount: Number(row.span_count),
  }));
}

export async function getTrace(traceId: string): Promise<{ summary: TraceSummary; spans: Span[] } | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from traces where workspace_id = $1 and trace_id = $2",
    [workspaceId, traceId],
  );
  if (!rows[0]) return null;
  const spans = await sql<Record<string, unknown>>(
    "select * from spans where workspace_id = $1 and trace_id = $2 order by started_at",
    [workspaceId, traceId],
  );
  return {
    summary: {
      traceId,
      rootName: String(rows[0].root_name),
      startedAt: iso(rows[0].started_at),
      durationMs: Number(rows[0].duration_ms),
      status: String(rows[0].status),
      spanCount: spans.length,
    },
    spans: spans.map((span) => ({
      spanId: String(span.span_id),
      parentSpanId: span.parent_span_id ? String(span.parent_span_id) : null,
      service: String(span.service),
      name: String(span.name),
      startedAt: iso(span.started_at),
      durationMs: Number(span.duration_ms),
      status: String(span.status),
    })),
  };
}
