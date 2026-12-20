import { handleRouteError, readJsonBody } from "@/lib/http";
import { checkReleaseHealth } from "@/lib/release-health";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const check = await checkReleaseHealth(requireText(body.deploymentId, "Release", 80));
    return Response.json(check);
  } catch (error) {
    return handleRouteError(error);
  }
}
