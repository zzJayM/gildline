import { handleRouteError, readJsonBody } from "@/lib/http";
import { publishSite, saveSite } from "@/lib/sites";
import { optionalText, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const site = await saveSite({
      repositoryId: requireText(body.repositoryId, "Repository", 80),
      name: requireText(body.name, "Site name", 40),
      branch: requireText(body.branch, "Branch", 80),
      folder: optionalText(body.folder, "Folder", 120),
    });
    const published = body.publish ? await publishSite(site.id) : site;
    return Response.json(published);
  } catch (error) {
    return handleRouteError(error);
  }
}
