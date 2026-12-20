import { AGENT_KINDS, askWorkshopAgent } from "@/lib/agents";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const kind = requireEnum(body.kind, AGENT_KINDS, "Agent");
    const targetId = typeof body.targetId === "string" ? body.targetId.trim().slice(0, 80) : "";
    const question = requireText(body.question, "Question", 500);
    return Response.json(await askWorkshopAgent({ kind, targetId, question }));
  } catch (error) {
    return handleRouteError(error);
  }
}
