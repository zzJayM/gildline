import { runExplore } from "@/lib/explore";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    return Response.json(await runExplore(requireText(body.query, "Query", 500)));
  } catch (error) {
    return handleRouteError(error);
  }
}
