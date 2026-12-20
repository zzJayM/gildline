import { currentActor } from "@/lib/actor";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { addSshKey } from "@/lib/ssh-keys";
import { requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const actor = await currentActor();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const key = await addSshKey(actor.userId, requireText(body.name, "Name", 80), requireText(body.publicKey, "Public key", 4000));
    return Response.json(key);
  } catch (error) {
    return handleRouteError(error);
  }
}
