import {
  EVENT_LEVELS,
  RUN_STATUSES,
  type EventLevel,
  type RunStatus,
} from "./types";
import { InputError, optionalIso, optionalText, requireNumber, requireText } from "./validate";

export const MAX_IMPORT_BYTES = 512_000;
export const MAX_IMPORT_ROWS = 400;

export type ImportEvent = {
  project: string;
  level: EventLevel;
  message: string;
  source: string;
  recordedAt: string;
  service?: string;
};

export type ImportMetric = {
  project: string;
  name: string;
  value: number;
  recordedAt: string;
  service?: string;
};

export type ImportRun = {
  project: string;
  name: string;
  status: RunStatus;
  durationMs: number;
  startedAt: string;
  ref: string;
  commitLabel: string;
  triggeredBy: string;
};

export type ImportDeployment = {
  project: string;
  environment: string;
  status: string;
  deployedAt: string;
};

export type ImportPayload = {
  events: ImportEvent[];
  metrics: ImportMetric[];
  runs: ImportRun[];
  deployments: ImportDeployment[];
};

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asList(value: unknown, field: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new InputError(`${field} must be a list`);
  return value;
}

function projectRef(value: unknown): string {
  return requireText(value, "Project", 40);
}

export function parseImportText(text: string): ImportPayload {
  const trimmed = text.trim();
  if (!trimmed) throw new InputError("Paste JSON or CSV to import");
  if (trimmed.length > MAX_IMPORT_BYTES) throw new InputError("Import is too large");
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return parseImportJson(JSON.parse(trimmed) as unknown);
  }
  return parseEventCsv(trimmed);
}

export function parseImportJson(value: unknown): ImportPayload {
  if (Array.isArray(value)) {
    return { events: value.map(parseEvent), metrics: [], runs: [], deployments: [] };
  }
  const record = asRecord(value, "Import");
  const payload: ImportPayload = {
    events: asList(record.events, "events").map(parseEvent),
    metrics: asList(record.metrics, "metrics").map(parseMetric),
    runs: asList(record.runs, "runs").map(parseRun),
    deployments: asList(record.deployments, "deployments").map(parseDeployment),
  };
  const total =
    payload.events.length + payload.metrics.length + payload.runs.length + payload.deployments.length;
  if (total === 0) throw new InputError("Import has no events, metrics, runs, or deployments");
  if (total > MAX_IMPORT_ROWS) throw new InputError(`Import is limited to ${MAX_IMPORT_ROWS} rows`);
  return payload;
}

function parseEvent(value: unknown): ImportEvent {
  const row = asRecord(value, "Event");
  const level = requireText(row.level, "Level", 12).toLowerCase();
  if (!EVENT_LEVELS.includes(level as EventLevel)) throw new InputError("Level is not valid");
  return {
    project: projectRef(row.project),
    level: level as EventLevel,
    message: requireText(row.message, "Message", 2000),
    source: optionalText(row.source, "Source", 80) || "import",
    recordedAt: optionalIso(row.recordedAt ?? row.recorded_at, "Recorded at"),
    service: optionalText(row.service, "Service", 80) || undefined,
  };
}

function parseMetric(value: unknown): ImportMetric {
  const row = asRecord(value, "Metric");
  return {
    project: projectRef(row.project),
    name: requireText(row.name, "Metric name", 80),
    value: requireNumber(row.value, "Value", -1_000_000_000, 1_000_000_000),
    recordedAt: optionalIso(row.recordedAt ?? row.recorded_at, "Recorded at"),
    service: optionalText(row.service, "Service", 80) || undefined,
  };
}

function parseRun(value: unknown): ImportRun {
  const row = asRecord(value, "Run");
  const status = requireText(row.status, "Status", 20).toLowerCase();
  if (!RUN_STATUSES.includes(status as RunStatus)) throw new InputError("Run status is not valid");
  return {
    project: projectRef(row.project),
    name: requireText(row.name ?? "verify", "Run name", 80),
    status: status as RunStatus,
    durationMs: requireNumber(row.durationMs ?? row.duration_ms ?? 0, "Duration", 0, 86_400_000),
    startedAt: optionalIso(row.startedAt ?? row.started_at, "Started at"),
    ref: optionalText(row.ref, "Ref", 80),
    commitLabel: optionalText(row.commitLabel ?? row.commit, "Commit", 80),
    triggeredBy: optionalText(row.triggeredBy ?? row.triggered_by, "Triggered by", 80) || "import",
  };
}

function parseDeployment(value: unknown): ImportDeployment {
  const row = asRecord(value, "Deployment");
  return {
    project: projectRef(row.project),
    environment: requireText(row.environment ?? "production", "Environment", 40),
    status: optionalText(row.status, "Status", 20) || "passed",
    deployedAt: optionalIso(row.deployedAt ?? row.deployed_at, "Deployed at"),
  };
}

export function parseEventCsv(text: string): ImportPayload {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) throw new InputError("CSV needs a header and at least one row");
  const header = splitCsvLine(lines[0]).map((cell) => cell.toLowerCase());
  const required = ["project", "level", "message"];
  for (const column of required) {
    if (!header.includes(column)) throw new InputError(`CSV is missing the ${column} column`);
  }
  const events = lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    header.forEach((column, index) => {
      row[column] = cells[index] ?? "";
    });
    return parseEvent({
      project: row.project,
      level: row.level,
      message: row.message,
      source: row.source,
      recordedAt: row.recordedat || row.recorded_at,
      service: row.service,
    });
  });
  if (events.length > MAX_IMPORT_ROWS) throw new InputError(`Import is limited to ${MAX_IMPORT_ROWS} rows`);
  return { events, metrics: [], runs: [], deployments: [] };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}
