import { handleRouteError, readJsonBody } from "@/lib/http";
import { createMetric, listProjects, listServices } from "@/lib/store";
import { InputError, optionalIso, optionalText, requireNumber, requireText } from "@/lib/validate";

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
    const metric = await createMetric({
      projectId,
      serviceId,
      name: requireText(body.name, "Name", 80),
      value: requireNumber(body.value, "Value", -1_000_000_000, 1_000_000_000),
      recordedAt: optionalIso(body.recordedAt, "Recorded at"),
    });
    return Response.json(metric, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
