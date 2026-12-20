import { signIn } from "@/lib/accounts";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { createSession, sessionCookie } from "@/lib/session";
import { requireText } from "@/lib/validate";
import { ready } from "@/lib/store";

export async function POST(request: Request) {
  try {
    await ready();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const actor = await signIn(requireText(body.email, "Email", 120), requireText(body.password, "Password", 200));
    const token = await createSession(actor.userId);
    return Response.json({ ok: true, name: actor.name }, { headers: { "set-cookie": sessionCookie(token) } });
  } catch (error) {
    return handleRouteError(error);
  }
}
