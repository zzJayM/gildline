import { currentWorkspaceId } from "@/lib/actor";
import { handleRouteError } from "@/lib/http";
import { runHttpChecks } from "@/lib/monitor";

export async function POST() {
  try {
    await runHttpChecks(await currentWorkspaceId());
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
