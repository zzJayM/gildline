import { handleRouteError, readJsonBody } from "@/lib/http";
import { createMonitor, listMonitors } from "@/lib/monitor";
import { getProjectByKey } from "@/lib/store";
import { InputError, requireEnum, requireText } from "@/lib/validate";

export async function GET() {
  try {
    return Response.json(await listMonitors());
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const project = await getProjectByKey(requireText(body.projectKey, "Project", 12));
    if (!project) throw new InputError("Project not found");
    const kind = requireEnum(body.kind, ["http", "agent"] as const, "Kind");
    const url = kind === "http" ? requireText(body.url, "URL", 300) : "";
    if (kind === "http") {
      const { assertSafeHttpUrl } = await import("@/lib/outbound");
      await assertSafeHttpUrl(url, "HTTP check");
    }
    const created = await createMonitor({
      projectId: project.id,
      name: requireText(body.name, "Name", 80),
      kind,
      url,
    });
    return Response.json(created, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
