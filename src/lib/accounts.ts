import { AuthError, type Actor } from "./actor";
import { iso, newId, sql } from "./db";
import { digestToken, hashSecret, newToken, verifySecret } from "./password";
import { seedSampleWorkshop } from "./seed";
import { InputError } from "./validate";

export type PublicUser = {
  id: string;
  email: string;
  name: string;
};

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "workshop";
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = slugify(base);
  let n = 2;
  while (true) {
    const rows = await sql<{ id: string }>("select id from workspaces where slug = $1", [slug]);
    if (!rows[0]) return slug;
    slug = `${slugify(base)}-${n}`;
    n += 1;
  }
}

export async function signUp(input: { email: string; name: string; password: string }): Promise<Actor> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) throw new InputError("Email is required");
  if (input.password.length < 8) throw new InputError("Password must be at least 8 characters");
  const existing = await sql<{ id: string }>("select id from users where email = $1", [email]);
  if (existing[0]) throw new InputError("That email already has an account");

  const userId = newId();
  const workspaceId = newId();
  const now = new Date().toISOString();
  const slug = await uniqueSlug(input.name || email.split("@")[0] || "workshop");
  await sql(
    "insert into users (id, email, name, password_hash, hosted_sub, created_at) values ($1,$2,$3,$4,null,$5)",
    [userId, email, input.name.trim(), await hashSecret(input.password), now],
  );
  await sql("insert into workspaces (id, slug, name, created_at) values ($1,$2,$3,$4)", [
    workspaceId,
    slug,
    `${input.name.trim()}'s workshop`,
    now,
  ]);
  await sql(
    "insert into workspace_members (workspace_id, user_id, role, created_at) values ($1,$2,'owner',$3)",
    [workspaceId, userId, now],
  );
  await sql(
    "insert into billing_state (id, trial_started_at, plan, updated_at, workspace_id) values ($1,$2,'trial',$3,$4)",
    [workspaceId, now, now, workspaceId],
  );
  await seedSampleWorkshop(workspaceId);
  const actor = {
    userId,
    email,
    name: input.name.trim(),
    workspaceId,
    workspaceSlug: slug,
    workspaceName: `${input.name.trim()}'s workshop`,
    role: "owner" as const,
  };
  const { seedSampleCode } = await import("./sample-code");
  await seedSampleCode(actor).catch((error) => {
    console.error(error);
  });
  return {
    userId,
    email,
    name: input.name.trim(),
    workspaceId,
    workspaceSlug: slug,
    workspaceName: `${input.name.trim()}'s workshop`,
    role: "owner",
  };
}

export async function signIn(email: string, password: string): Promise<Actor> {
  const normalized = email.trim().toLowerCase();
  const { assertLoginAllowed, clearLoginFailures, recordLoginFailure } = await import("./rate-limit");
  await assertLoginAllowed(normalized);
  const rows = await sql<{ id: string; email: string; name: string; password_hash: string }>(
    "select id, email, name, password_hash from users where email = $1",
    [normalized],
  );
  const user = rows[0];
  if (!user || !(await verifySecret(password, user.password_hash))) {
    await recordLoginFailure(normalized);
    throw new AuthError("Email or password is not correct");
  }
  await clearLoginFailures(normalized);
  return actorForUser(user.id);
}

export async function actorForUser(userId: string, workspaceId?: string): Promise<Actor> {
  const rows = await sql<{
    user_id: string;
    email: string;
    name: string;
    workspace_id: string;
    slug: string;
    workspace_name: string;
    role: string;
  }>(
    `select u.id as user_id, u.email, u.name, w.id as workspace_id, w.slug, w.name as workspace_name, m.role
     from users u
     join workspace_members m on m.user_id = u.id
     join workspaces w on w.id = m.workspace_id
     where u.id = $1 ${workspaceId ? "and w.id = $2" : ""}
     order by m.created_at
     limit 1`,
    workspaceId ? [userId, workspaceId] : [userId],
  );
  const row = rows[0];
  if (!row) throw new AuthError("This account has no workshop");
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

export async function actorForAccessToken(token: string, workspaceId?: string): Promise<Actor | null> {
  const rows = await sql<{ user_id: string }>("select user_id from access_tokens where token_hash = $1", [digestToken(token)]);
  if (!rows[0]) return null;
  await sql("update access_tokens set last_used_at = $2 where token_hash = $1", [digestToken(token), new Date().toISOString()]);
  try {
    return await actorForUser(rows[0].user_id, workspaceId);
  } catch {
    return null;
  }
}

export async function actorForGit(emailOrToken: string, passwordOrToken: string): Promise<Actor | null> {
  const tokenRows = await sql<{ user_id: string }>("select user_id from access_tokens where token_hash = $1", [
    digestToken(passwordOrToken),
  ]);
  if (tokenRows[0]) {
    await sql("update access_tokens set last_used_at = $2 where token_hash = $1", [
      digestToken(passwordOrToken),
      new Date().toISOString(),
    ]);
    return actorForUser(tokenRows[0].user_id);
  }
  try {
    return await signIn(emailOrToken, passwordOrToken);
  } catch {
    return null;
  }
}

export async function ensureHostedUser(input: { sub: string; email: string; name: string }): Promise<Actor> {
  const existing = await sql<{ id: string }>("select id from users where hosted_sub = $1", [input.sub]);
  if (existing[0]) return actorForUser(existing[0].id);
  const email = (input.email || `${input.sub}@hosted.gildline.local`).toLowerCase();
  const byEmail = await sql<{ id: string }>("select id from users where email = $1", [email]);
  if (byEmail[0]) {
    throw new AuthError("Sign in with the Gildline password for this email");
  }
  const password = newToken();
  const actor = await signUp({ email, name: input.name, password });
  await sql("update users set hosted_sub = $2, password_hash = $3 where id = $1", [
    actor.userId,
    input.sub,
    await hashSecret(newToken()),
  ]);
  return actor;
}

export async function listMembers(workspaceId: string) {
  const rows = await sql<{ user_id: string; email: string; name: string; role: string; created_at: string | Date }>(
    `select m.user_id, u.email, u.name, m.role, m.created_at
     from workspace_members m
     join users u on u.id = m.user_id
     where m.workspace_id = $1
     order by m.created_at`,
    [workspaceId],
  );
  return rows.map((row) => ({
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: iso(row.created_at),
  }));
}

export async function addMember(actor: Actor, email: string, role: "owner" | "member"): Promise<void> {
  if (actor.role !== "owner") throw new InputError("Only a workshop owner can add members");
  const users = await sql<{ id: string }>("select id from users where email = $1", [email.trim().toLowerCase()]);
  if (!users[0]) throw new InputError("That person needs a Gildline account first");
  await sql(
    `insert into workspace_members (workspace_id, user_id, role, created_at)
     values ($1,$2,$3,$4)
     on conflict (workspace_id, user_id) do update set role = excluded.role`,
    [actor.workspaceId, users[0].id, role, new Date().toISOString()],
  );
}

export async function createAccessToken(userId: string, name: string): Promise<{ id: string; token: string }> {
  const token = newToken();
  const id = newId();
  await sql(
    "insert into access_tokens (id, user_id, name, token_hash, created_at) values ($1,$2,$3,$4,$5)",
    [id, userId, name, digestToken(token), new Date().toISOString()],
  );
  return { id, token };
}

export async function revokeAccessToken(userId: string, tokenId: string): Promise<void> {
  const rows = await sql<{ id: string }>("delete from access_tokens where id = $1 and user_id = $2 returning id", [
    tokenId,
    userId,
  ]);
  if (!rows[0]) throw new InputError("Token not found");
}

export async function listAccessTokens(userId: string) {
  const rows = await sql<{ id: string; name: string; created_at: string | Date; last_used_at: string | Date | null }>(
    "select id, name, created_at, last_used_at from access_tokens where user_id = $1 order by created_at desc",
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: iso(row.created_at),
    lastUsedAt: row.last_used_at ? iso(row.last_used_at) : null,
  }));
}

export async function findWorkspaceBySlug(slug: string) {
  const rows = await sql<{ id: string; slug: string; name: string }>(
    "select id, slug, name from workspaces where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

export async function userBelongsToWorkspace(userId: string, workspaceId: string): Promise<boolean> {
  const rows = await sql<{ user_id: string }>(
    "select user_id from workspace_members where user_id = $1 and workspace_id = $2",
    [userId, workspaceId],
  );
  return Boolean(rows[0]);
}
