import { currentWorkspaceId } from "./actor";
import { iso, sql } from "./db";
import { formatWhen } from "./format";
import { querySource } from "./sources";
import { rangeStart } from "./time";
import type { TimeRange } from "./types";
import { InputError } from "./validate";

export type ExploreResult = {
  title: string;
  columns: string[];
  rows: string[][];
  note: string;
};

export async function runExplore(query: string): Promise<ExploreResult> {
  const text = query.trim();
  if (!text) throw new InputError("Write a query first");
  const compare = text.match(/^compare\s+(metrics|logs)\s+(\S+)\s+(1d|7d|30d)\s+vs\s+(1d|7d|30d)$/i);
  if (compare) {
    const left = await series(compare[1].toLowerCase(), compare[2], compare[3] as TimeRange);
    const right = await series(compare[1].toLowerCase(), compare[2], compare[4] as TimeRange);
    return {
      title: `${compare[2]} in ${compare[3]} and ${compare[4]}`,
      columns: ["window", "count", "average"],
      rows: [
        [compare[3], String(left.count), left.average],
        [compare[4], String(right.count), right.average],
      ],
      note: "Each window is measured from now.",
    };
  }
  const metric = text.match(/^metrics\s+(\S+)(?:\s+last\s+(1d|7d|30d))?$/i);
  if (metric) {
    const range = (metric[2] as TimeRange) || "7d";
    const rows = await sql<Record<string, unknown>>(
      `select name, value, recorded_at from metric_points
       where workspace_id = $1 and name = $2 and recorded_at >= $3
       order by recorded_at desc limit 100`,
      [await currentWorkspaceId(), metric[1], rangeStart(range).toISOString()],
    );
    return {
      title: `Metric ${metric[1]}`,
      columns: ["name", "value", "recorded"],
      rows: rows.map((row) => [String(row.name), String(row.value), formatWhen(iso(row.recorded_at))]),
      note: rows.length ? "" : "No metric points matched that query.",
    };
  }
  const logs = text.match(/^logs(?:\s+level=(\S+))?(?:\s+contains=(\S+))?(?:\s+last\s+(1d|7d|30d))?$/i);
  if (logs) {
    const range = (logs[3] as TimeRange) || "7d";
    const params: unknown[] = [await currentWorkspaceId(), rangeStart(range).toISOString()];
    let where = "workspace_id = $1 and recorded_at >= $2";
    if (logs[1]) {
      params.push(logs[1]);
      where += ` and level = $${params.length}`;
    }
    if (logs[2]) {
      params.push(`%${logs[2]}%`);
      where += ` and message ilike $${params.length}`;
    }
    const rows = await sql<Record<string, unknown>>(
      `select level, message, source, recorded_at from events where ${where} order by recorded_at desc limit 100`,
      params,
    );
    return {
      title: "Logs",
      columns: ["level", "message", "source", "recorded"],
      rows: rows.map((row) => [String(row.level), String(row.message), String(row.source), formatWhen(iso(row.recorded_at))]),
      note: rows.length ? "" : "No log lines matched that query.",
    };
  }
  const source = text.match(/^source\s+(\S+)\s+([\s\S]+)$/i);
  if (source) {
    const result = await querySource(source[1].toLowerCase(), source[2]);
    return { title: `Source ${source[1]}`, columns: result.columns, rows: result.rows, note: result.status };
  }
  throw new InputError("Use metrics, logs, compare, or source. Example: metrics latency_ms last 7d");
}

async function series(kind: string, name: string, range: TimeRange): Promise<{ count: number; average: string }> {
  const since = rangeStart(range).toISOString();
  if (kind === "metrics") {
    const rows = await sql<{ count: string; average: string | null }>(
      `select count(*)::text as count, avg(value)::text as average from metric_points
       where workspace_id = $1 and name = $2 and recorded_at >= $3`,
      [await currentWorkspaceId(), name, since],
    );
    return { count: Number(rows[0]?.count ?? 0), average: rows[0]?.average ? Number(rows[0].average).toFixed(2) : "0" };
  }
  const rows = await sql<{ count: string }>(
    `select count(*)::text as count from events where workspace_id = $1 and level = $2 and recorded_at >= $3`,
    [await currentWorkspaceId(), name, since],
  );
  return { count: Number(rows[0]?.count ?? 0), average: "0" };
}
