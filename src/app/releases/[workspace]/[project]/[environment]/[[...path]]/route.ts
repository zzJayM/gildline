import { currentActor } from "@/lib/actor";
import { readDeployedFile, workspaceIdForSlug } from "@/lib/deploy";
import { handleRouteError } from "@/lib/http";
import { publishedSiteHeaders } from "@/lib/sites";
import { userBelongsToWorkspace } from "@/lib/accounts";

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspace: string; project: string; environment: string; path?: string[] }> },
) {
  try {
    const params = await context.params;
    const actor = await currentActor();
    const workspaceId = await workspaceIdForSlug(params.workspace);
    if (!workspaceId || !(await userBelongsToWorkspace(actor.userId, workspaceId))) {
      return new Response("Not found", { status: 404 });
    }
    const file = await readDeployedFile(workspaceId, params.project, params.environment, (params.path ?? []).join("/"));
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(file.body), { headers: publishedSiteHeaders(file.type) });
  } catch (error) {
    return handleRouteError(error);
  }
}
