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
      logs: Array.isArray(body.logs)
        ? body.logs.map((entry) => {
            const row = entry as { level?: string; message?: string };
            return { level: String(row.level ?? "info"), message: String(row.message ?? "") };
          })
        : [],
    });
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
