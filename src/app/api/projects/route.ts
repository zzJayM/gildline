import { handleRouteError, readJsonBody } from "@/lib/http";
import { createProject } from "@/lib/store";
import { optionalText, projectKey, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const project = await createProject({
      key: projectKey(body.key),
      name: requireText(body.name, "Name", 80),
      summary: requireText(body.summary, "Summary", 280),
      accent: optionalText(body.accent, "Accent", 20) || undefined,
    });
    return Response.json(project, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
