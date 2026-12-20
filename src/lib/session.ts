import { cookies, headers } from "next/headers";
import { digestToken, newToken } from "./password";
import { iso, newId, sql } from "./db";
import type { Actor, ActorRole } from "./actor";

export const SESSION_COOKIE = "gildline_session";
const SESSION_DAYS = 14;

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await sql(
    "insert into sessions (id, user_id, token_hash, expires_at, created_at) values ($1,$2,$3,$4,$5)",
    [newId(), userId, digestToken(token), expires.toISOString(), now.toISOString()],
  );
  return token;
}

export async function deleteSession(token: string): Promise<void> {
  await sql("delete from sessions where token_hash = $1", [digestToken(token)]);
}

export async function actorFromSessionToken(token: string): Promise<Actor | null> {
  const rows = await sql<{
    user_id: string;
    email: string;
    name: string;
    workspace_id: string;
    slug: string;
    workspace_name: string;
    role: string;
    expires_at: string | Date;
  }>(
    `select u.id as user_id, u.email, u.name, w.id as workspace_id, w.slug, w.name as workspace_name, m.role, s.expires_at
     from sessions s
     join users u on u.id = s.user_id
     join workspace_members m on m.user_id = u.id
     join workspaces w on w.id = m.workspace_id
     where s.token_hash = $1
     order by m.created_at
     limit 1`,
    [digestToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  if (new Date(iso(row.expires_at)).getTime() <= Date.now()) {
    await sql("delete from sessions where token_hash = $1", [digestToken(token)]);
    return null;
  }
  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    workspaceId: row.workspace_id,
    workspaceSlug: row.slug,
    workspaceName: row.workspace_name,
    role: row.role === "owner" ? "owner" : "member",
  };
}

export async function loadActorFromRequest(): Promise<Actor | null> {
  const hosted = await loadHostedActor();
  if (hosted) return hosted;
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (!token) return null;
    return actorFromSessionToken(token);
  } catch {
    return null;
  }
}

async function loadHostedActor(): Promise<Actor | null> {
  if (!(process.env.CURSOR_APP_ID?.trim())) return null;
  try {
    const { getIdentity } = await import("../../cursor/identity");
    const headerList = await headers();
    const identity = await getIdentity(headerList);
    if (!identity.verified || identity.kind !== "person") return null;
    if (identity.email && !identity.emailVerified) return null;
    const { ensureHostedUser } = await import("./accounts");
    return ensureHostedUser({
      sub: identity.sub,
      email: identity.email,
      name: identity.name || identity.email || "Signed-in visitor",
    });
  } catch {
    return null;
  }
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export type { ActorRole };
