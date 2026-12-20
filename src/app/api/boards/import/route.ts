import { importExample } from "@/lib/boards";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const id = await importExample(
      requireEnum(body.kind, ["dashboard", "plugin"] as const, "Kind"),
      requireText(body.file, "File", 80),
    );
    return Response.json({ id });
  } catch (error) {
    return handleRouteError(error);
  }
}
