import { saveChannel } from "@/lib/delivery";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { optionalText, requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const channel = await saveChannel({
      kind: requireEnum(body.kind, ["email", "slack", "pagerduty"] as const, "Kind"),
      label: requireText(body.label, "Label", 80),
      destination: optionalText(body.destination, "Destination", 300),
      secret: optionalText(body.secret, "Secret", 300),
    });
    return Response.json(channel);
  } catch (error) {
    return handleRouteError(error);
  }
}
