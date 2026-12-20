import { handleRouteError, readJsonBody } from "@/lib/http";
import { saveStatusPage } from "@/lib/status-pages";
import { getProjectByKey } from "@/lib/store";
import { InputError, optionalText, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const project = await getProjectByKey(requireText(body.projectKey, "Project", 12));
    if (!project) throw new InputError("Project not found");
    const serviceIds = Array.isArray(body.serviceIds) ? body.serviceIds.map((item) => String(item)) : [];
    const page = await saveStatusPage({
      projectId: project.id,
      title: requireText(body.title, "Title", 80),
      slug: optionalText(body.slug, "Name", 40) || project.key.toLowerCase(),
      published: body.published === true,
      serviceIds,
    });
    return Response.json(page);
  } catch (error) {
    return handleRouteError(error);
  }
}
