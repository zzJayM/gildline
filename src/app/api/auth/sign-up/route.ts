import { signUp } from "@/lib/accounts";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { createSession, sessionCookie } from "@/lib/session";
import { requireText } from "@/lib/validate";
import { ready } from "@/lib/store";

export async function POST(request: Request) {
  try {
    await ready();
    const { assertSignupAllowed, signupClientKey } = await import("@/lib/rate-limit");
    await assertSignupAllowed(signupClientKey(request.headers));
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const actor = await signUp({
      email: requireText(body.email, "Email", 120),
      name: requireText(body.name, "Name", 80),
      password: requireText(body.password, "Password", 200),
    });
    const token = await createSession(actor.userId);
    return Response.json(
      { ok: true, name: actor.name },
      { status: 201, headers: { "set-cookie": sessionCookie(token) } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
