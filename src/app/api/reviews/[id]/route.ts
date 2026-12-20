import { handleRouteError, readJsonBody } from "@/lib/http";
import { routeId } from "@/lib/route-id";
import { updateReview } from "@/lib/store";
import { reviewStatus } from "@/lib/validate";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await params;
    const id = routeId(rawId);
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const review = await updateReview(id, reviewStatus(body.status));
    return Response.json(review);
  } catch (error) {
    return handleRouteError(error);
  }
}
