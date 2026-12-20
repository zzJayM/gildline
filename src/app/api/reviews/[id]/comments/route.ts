import { addReviewComment } from "@/lib/diffs";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { routeId } from "@/lib/route-id";
import { requireNumber, requireText } from "@/lib/validate";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await params;
    const id = routeId(rawId);
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const comment = await addReviewComment({
      reviewId: id,
      path: requireText(body.path, "Path", 240),
      line: requireNumber(body.line, "Line", 1, 100000),
      body: requireText(body.body, "Comment", 2000),
    });
    return Response.json(comment);
  } catch (error) {
    return handleRouteError(error);
  }
}
