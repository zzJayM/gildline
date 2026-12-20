import { deployRun } from "@/lib/deploy";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const deployed = await deployRun({
      runId: requireText(body.runId, "Build", 80),
      environment: requireText(body.environment, "Environment", 20),
    });
    return Response.json(deployed);
  } catch (error) {
    return handleRouteError(error);
  }
}
