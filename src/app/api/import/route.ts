import { handleRouteError, readJsonBody } from "@/lib/http";
import { parseImportText } from "@/lib/import";
import { importPayload } from "@/lib/store";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const payload = parseImportText(requireText(body.text, "Payload", 512_000));
    const result = await importPayload(payload);
    return Response.json(result, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
