import { cookies } from "next/headers";
import { clearSessionCookie, deleteSession, SESSION_COOKIE } from "@/lib/session";

export async function POST() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token);
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSessionCookie() } });
}
