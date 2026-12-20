import { handleRouteError, readJsonBody } from "@/lib/http";
import { createRun, listProjects } from "@/lib/store";
import { InputError, optionalIso, optionalText, requireNumber, requireText, runStatus } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const projectId = requireText(body.projectId, "Project", 80);
    const projects = await listProjects();
    if (!projects.some((project) => project.id === projectId)) throw new InputError("Project not found");
    const run = await createRun({
      projectId,
      name: requireText(body.name, "Name", 80),
      status: runStatus(body.status),
      durationMs: requireNumber(body.durationMs ?? 0, "Duration", 0, 86_400_000),
      startedAt: optionalIso(body.startedAt, "Started at"),
      ref: optionalText(body.ref, "Ref", 80),
      commitLabel: optionalText(body.commitLabel, "Commit", 80),
      triggeredBy: optionalText(body.triggeredBy, "Triggered by", 80) || "workshop",
    });
    return Response.json(run, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
