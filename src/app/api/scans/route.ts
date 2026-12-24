import { handleRouteError, readJsonBody } from "@/lib/http";
import { scanRepository } from "@/lib/scan";
import { assertGitRef } from "@/lib/git-ref";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const scan = await scanRepository(
      requireText(body.repositoryId, "Repository", 80),
      assertGitRef(requireText(body.ref, "Ref", 80)),
    );
    return Response.json(scan);
  } catch (error) {
    return handleRouteError(error);
  }
}
