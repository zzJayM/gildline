import { grantBoard } from "@/lib/boards";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    await grantBoard(
      requireText(body.dashboardId, "Dashboard", 80),
      requireText(body.userId, "Person", 80),
      requireEnum(body.access ?? "view", ["view", "edit"] as const, "Access"),
    );
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
