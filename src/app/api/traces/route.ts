import { handleRouteError, readJsonBody } from "@/lib/http";
import { recordTrace } from "@/lib/traces";
import { InputError, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    if (!Array.isArray(body.spans)) throw new InputError("Spans are required");
    const trace = await recordTrace({
      traceId: requireText(body.traceId, "Trace id", 80),
      spans: body.spans.map((span) => {
        const item = span as Record<string, unknown>;
        return {
          spanId: requireText(item.spanId, "Span id", 80),
          parentSpanId: typeof item.parentSpanId === "string" ? item.parentSpanId : null,
          service: requireText(item.service, "Service", 80),
          name: requireText(item.name, "Name", 120),
          startedAt: requireText(item.startedAt, "Start", 40),
          durationMs: Number(item.durationMs) || 0,
          status: typeof item.status === "string" ? item.status : "ok",
        };
      }),
    });
    return Response.json(trace);
  } catch (error) {
    return handleRouteError(error);
  }
}
