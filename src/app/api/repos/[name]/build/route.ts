import { enqueueBuild, saveBuildDefinition } from "@/lib/builds";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { getRepository } from "@/lib/repos";
import { assertGitRef } from "@/lib/git-ref";
import { InputError, requireText } from "@/lib/validate";

export async function POST(request: Request, context: { params: Promise<{ name: string }> }) {
  try {
    const { name } = await context.params;
    const repository = await getRepository(name);
    if (!repository) throw new InputError("Repository not found");
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    if (body.steps !== undefined) {
      await saveBuildDefinition({
        repositoryId: repository.id,
        steps: requireText(body.steps, "Steps", 4000),
        timeoutSeconds: Number(body.timeoutSeconds ?? 60),
        allowNetwork: false,
      });
    }
    if (body.start) {
      const runId = await enqueueBuild({
        repository,
        ref: assertGitRef(String(body.ref ?? repository.defaultBranch)),
        triggeredBy: "manual",
      });
      return Response.json({ ok: true, runId }, { status: 201 });
    }
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
