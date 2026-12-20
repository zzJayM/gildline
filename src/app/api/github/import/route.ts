import { importGithubRepository } from "@/lib/github-import";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const imported = await importGithubRepository(requireText(body.repository, "Repository", 200));
    return Response.json(imported, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
