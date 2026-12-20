import { handleRouteError, readJsonBody } from "@/lib/http";
import { saveBranchRule } from "@/lib/protect";
import { requireNumber, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const rule = await saveBranchRule({
      repositoryId: requireText(body.repositoryId, "Repository", 80),
      branch: requireText(body.branch, "Branch", 80),
      protectPushes: body.protectPushes !== false,
      requiredApprovals: requireNumber(body.requiredApprovals ?? 1, "Approvals", 0, 10),
    });
    return Response.json(rule);
  } catch (error) {
    return handleRouteError(error);
  }
}
