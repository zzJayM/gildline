import { createRepository, listRepositories } from "@/lib/repos";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { optionalText, requireText } from "@/lib/validate";
import { getProjectByKey } from "@/lib/store";
import { InputError } from "@/lib/validate";

export async function GET() {
  try {
    return Response.json(await listRepositories());
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const projectKey = optionalText(body.projectKey, "Project", 12);
    const project = projectKey ? await getProjectByKey(projectKey) : null;
    if (projectKey && !project) throw new InputError("Project not found");
    const repo = await createRepository({
      name: requireText(body.name, "Name", 64),
      summary: optionalText(body.summary, "Summary", 280),
      projectId: project?.id ?? null,
    });
    return Response.json(repo, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
