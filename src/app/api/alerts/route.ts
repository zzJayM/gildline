import { handleRouteError, readJsonBody } from "@/lib/http";
import { createAlertRule, listProjects } from "@/lib/store";
import { InputError, alertKind, optionalText, requireNumber, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const projectId = optionalText(body.projectId, "Project", 80) || null;
    if (projectId) {
      const projects = await listProjects();
      if (!projects.some((project) => project.id === projectId)) throw new InputError("Project not found");
    }
    const rule = await createAlertRule({
      name: requireText(body.name, "Name", 80),
      kind: alertKind(body.kind),
      projectId,
      threshold: requireNumber(body.threshold, "Threshold", 0, 1_000_000),
      windowMinutes: requireNumber(body.windowMinutes ?? 60, "Window", 5, 60 * 24 * 30),
    });
    return Response.json(rule, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
