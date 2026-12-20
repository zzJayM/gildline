import { handleRouteError, readJsonBody } from "@/lib/http";
import { recordAgentReport } from "@/lib/monitor";
import { InputError } from "@/lib/validate";
import { ready } from "@/lib/store";

export async function POST(request: Request) {
  try {
    await ready();
    const header = request.headers.get("authorization") ?? "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    if (!token) throw new InputError("Agent token is required");
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    await recordAgentReport(token, {
      cpu: Number(body.cpu ?? 0),
      memory: Number(body.memory ?? 0),
      disk: Number(body.disk ?? 0),
      logs: readReportLogs(body.logs),
    });
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

function readReportLogs(value: unknown): Array<{ level: string; message: string }> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new InputError("Logs must be a list");
  return value.map((entry) => {
    if (!entry || typeof entry !== "object") throw new InputError("Each log entry must be an object");
    const row = entry as { level?: unknown; message?: unknown };
    if (row.level !== undefined && typeof row.level !== "string") throw new InputError("Log level is not valid");
    if (row.message !== undefined && typeof row.message !== "string") throw new InputError("Log message must be text");
    return {
      level: row.level ?? "info",
      message: row.message ?? "",
    };
  });
}
