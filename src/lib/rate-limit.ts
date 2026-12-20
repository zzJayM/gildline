import { newId, sql } from "./db";

const WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LIMIT = 8;
const SIGNUP_LIMIT = 10;
const AGENT_REPORT_LIMIT = 60;

export class RateLimitError extends Error {
  status = 429;
}

export async function resetRateLimitsForTests(): Promise<void> {
  await sql("delete from auth_rate_events").catch(() => undefined);
}

export async function assertLoginAllowed(email: string): Promise<void> {
  if ((await recentCount("login", email)) >= LOGIN_LIMIT) {
    throw new RateLimitError("Too many sign-in attempts. Wait a few minutes and try again.");
  }
}

export async function recordLoginFailure(email: string): Promise<void> {
  await remember("login", email);
}

export async function clearLoginFailures(email: string): Promise<void> {
  await sql("delete from auth_rate_events where kind = $1 and rate_key = $2", ["login", normalize(email)]);
}

export function signupClientKey(headers: Headers, trustedProxy = Boolean(process.env.CURSOR_APP_ID?.trim())): string {
  if (!trustedProxy) return "local";
  const forwarded = headers.get("x-forwarded-for") ?? "";
  const hops = forwarded
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return hops.at(-1) || "local";
}

export async function assertSignupAllowed(key: string): Promise<void> {
  if ((await recentCount("signup", key)) >= SIGNUP_LIMIT) {
    throw new RateLimitError("Too many accounts were created from this connection. Wait and try again.");
  }
  await remember("signup", key);
}

export async function assertAgentReportAllowed(monitorId: string): Promise<void> {
  if ((await recentCount("agent-report", monitorId)) >= AGENT_REPORT_LIMIT) {
    throw new RateLimitError("This monitor has sent too many reports. Wait a few minutes and try again.");
  }
  await remember("agent-report", monitorId);
}

async function recentCount(kind: string, key: string): Promise<number> {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  await sql("delete from auth_rate_events where created_at < $1", [cutoff]);
  const rows = await sql<{ count: string | number }>(
    "select count(*)::int as count from auth_rate_events where kind = $1 and rate_key = $2 and created_at >= $3",
    [kind, normalize(key), cutoff],
  );
  return Number(rows[0]?.count ?? 0);
}

async function remember(kind: string, key: string): Promise<void> {
  await sql("insert into auth_rate_events (id, kind, rate_key, created_at) values ($1,$2,$3,$4)", [
    newId(),
    kind,
    normalize(key),
    new Date().toISOString(),
  ]);
}

function normalize(value: string): string {
  return value.trim().toLowerCase() || "unknown";
}
