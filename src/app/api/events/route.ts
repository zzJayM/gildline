import { handleRouteError, readJsonBody } from "@/lib/http";
import { createEvent, listProjects, listServices } from "@/lib/store";
import { InputError, eventLevel, optionalIso, optionalText, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const projectId = optionalText(body.projectId, "Project", 80) || null;
    if (projectId) {
      const projects = await listProjects();
      if (!projects.some((project) => project.id === projectId)) throw new InputError("Project not found");
    }
    const serviceId = optionalText(body.serviceId, "Service", 80) || null;
    if (serviceId) {
      const services = await listServices();
      if (!services.some((service) => service.id === serviceId)) throw new InputError("Service not found");
    }
    const event = await createEvent({
      projectId,
      serviceId,
      level: eventLevel(body.level),
      message: requireText(body.message, "Message", 2000),
      source: optionalText(body.source, "Source", 80) || "workshop",
      recordedAt: optionalIso(body.recordedAt, "Recorded at"),
    });
    return Response.json(event, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
