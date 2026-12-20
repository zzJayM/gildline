import { handleRouteError, readJsonBody } from "@/lib/http";
import { setAlertEnabled } from "@/lib/store";
import { InputError } from "@/lib/validate";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    if (typeof body.enabled !== "boolean") throw new InputError("Enabled must be true or false");
    const rule = await setAlertEnabled(id, body.enabled);
    return Response.json(rule);
  } catch (error) {
    return handleRouteError(error);
  }
}
