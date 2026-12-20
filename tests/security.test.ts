import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { POST as addNote } from "../src/app/api/issues/[id]/notes/route";
import { GET as readPublishedPage } from "../src/app/pages/[workspace]/[site]/[[...path]]/route";
import { addMember, createAccessToken, ensureHostedUser, revokeAccessToken, signIn, signUp } from "../src/lib/accounts";
import { currentActor, currentWorkspaceId, setFallbackActor } from "../src/lib/actor";
import { closeDb, sql } from "../src/lib/db";
import { assertSafeHttpUrl, assertSlackWebhook, safeHttpFetch } from "../src/lib/outbound";
import { assertSignupAllowed, signupClientKey } from "../src/lib/rate-limit";
import { hashSecret, verifySecret } from "../src/lib/password";
import { RateLimitError, resetRateLimitsForTests } from "../src/lib/rate-limit";
import { safeNextPath } from "../src/lib/redirect";
import { createRepository } from "../src/lib/repos";
import { isPublicPath, requiresSession } from "../src/lib/public-paths";
import { isInside } from "../src/lib/safe-path";
import { actorFromSessionToken, createSession, sessionCookie } from "../src/lib/session";
import { PUBLISHED_SITE_CSP, publishedSiteHeaders, readPublishedSite, saveSite, siteRoot } from "../src/lib/sites";
import { resetReadyForTests, resetSampleWorkshop } from "../src/lib/store";

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  await resetRateLimitsForTests();
  await closeDb();
  resetReadyForTests();
});

describe("sign-in and redirects", () => {
  it("stores scrypt parameters and still checks an older hash", async () => {
    const hash = await hashSecret("correct horse");
    expect(hash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifySecret("correct horse", hash)).toBe(true);
    const legacy = await legacyHash("correct horse");
    expect(await verifySecret("correct horse", legacy)).toBe(true);
  });

  it("sets an HttpOnly session cookie and stops repeated failed sign-ins", async () => {
    expect(sessionCookie("token")).toContain("HttpOnly");
    expect(sessionCookie("token")).toContain("SameSite=Lax");
    const email = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await expect(signIn(email, "wrong-password")).rejects.toThrow(/not correct/);
    }
    await expect(signIn(email, "password1")).rejects.toBeInstanceOf(RateLimitError);
  });

  it("keeps the post-sign-in destination on this site", () => {
    expect(safeNextPath("/pricing")).toBe("/pricing");
    expect(safeNextPath("/pricing?plan=monthly")).toBe("/pricing?plan=monthly");
    expect(safeNextPath("https://example.com")).toBe("/");
    expect(safeNextPath("//example.com")).toBe("/");
    expect(safeNextPath("/\\example.com")).toBe("/");
  });

  it("does not attach a hosted sign-in to an existing password account", async () => {
    const email = `owner-${crypto.randomUUID()}@example.com`;
    await signUp({ email, name: "Local Owner", password: "password1" });
    await expect(ensureHostedUser({ sub: "hosted-visitor", email, name: "Hosted Visitor" })).rejects.toThrow(
      /Gildline password/,
    );
  });
});

describe("workshop access and outbound addresses", () => {
  it("lets only an owner restore the sample workshop", async () => {
    const owner = await currentActor();
    const member = await signUp({
      email: `member-${crypto.randomUUID()}@example.com`,
      name: "Workshop Member",
      password: "password1",
    });
    await addMember(owner, member.email, "member");
    setFallbackActor({ ...member, workspaceId: owner.workspaceId, role: "member" });
    await expect(resetSampleWorkshop()).rejects.toThrow(/owner/);
  });

  it("revokes a Git access token for the signed-in account", async () => {
    const actor = await currentActor();
    const created = await createAccessToken(actor.userId, "laptop");
    await revokeAccessToken(actor.userId, created.id);
    const rows = await sql<{ id: string }>("select id from access_tokens where id = $1", [created.id]);
    expect(rows).toHaveLength(0);
  });

  it("keeps published site files inside the site folder", async () => {
    expect(isInside("/tmp/site", "/tmp/site/index.html")).toBe(true);
    expect(isInside("/tmp/site", "/tmp/site/../secret")).toBe(false);
    expect(await readPublishedSite("missing", "site", "../secret")).toBeNull();
  });

  it("serves published pages without scripts or the main app origin", async () => {
    const headers = publishedSiteHeaders("text/html; charset=utf-8");
    expect(headers["content-security-policy"]).toBe(PUBLISHED_SITE_CSP);
    expect(PUBLISHED_SITE_CSP).toContain("sandbox");
    expect(PUBLISHED_SITE_CSP).toContain("default-src 'none'");
    expect(PUBLISHED_SITE_CSP).not.toContain("allow-scripts");
    expect(PUBLISHED_SITE_CSP).not.toContain("allow-same-origin");
    expect(PUBLISHED_SITE_CSP).not.toContain("script-src");

    const repo = await createRepository({ name: "pages-guard", summary: "Static pages", projectId: null });
    const site = await saveSite({ repositoryId: repo.id, name: "guard-site", branch: "main", folder: "" });
    const workspaceId = await currentWorkspaceId();
    const root = siteRoot(workspaceId, site.name);
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "index.html"), "<!doctype html><title>Harbor</title><h1>Harbor site</h1>");
    await writeFile(path.join(root, "site.css"), "h1 { color: black; }");
    await sql("update sites set published = true where id = $1", [site.id]);
    const slug = (await sql<{ slug: string }>("select slug from workspaces where id = $1", [workspaceId]))[0].slug;

    const page = await readPublishedPage(new Request("http://gildline.test/pages"), {
      params: Promise.resolve({ workspace: slug, site: site.name, path: [] }),
    });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Harbor site");
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("content-security-policy")).toBe(PUBLISHED_SITE_CSP);

    const css = await readPublishedPage(new Request("http://gildline.test/pages"), {
      params: Promise.resolve({ workspace: slug, site: site.name, path: ["site.css"] }),
    });
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    expect(css.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("blocks metadata addresses, and blocks local addresses on a published host", async () => {
    await expect(assertSafeHttpUrl("http://169.254.169.254/latest", "HTTP check")).rejects.toThrow(/private or local/);
    await expect(assertSafeHttpUrl("http://127.0.0.1:9/health", "HTTP check")).resolves.toBeInstanceOf(URL);
    process.env.CURSOR_APP_ID = "published-app";
    await expect(assertSafeHttpUrl("http://127.0.0.1:9/health", "HTTP check")).rejects.toThrow(/private or local/);
    await expect(assertSafeHttpUrl("http://10.0.0.8/health", "HTTP check")).rejects.toThrow(/private or local/);
    expect(() => assertSlackWebhook("https://example.com/hook")).toThrow(/Slack/);
    expect(() => assertSlackWebhook("https://hooks.slack.com/services/T000/B000/TEST")).not.toThrow();
  });

  it("reads a local HTTP check through the address that was already resolved", async () => {
    const server = createServer((_request, response) => {
      response.statusCode = 204;
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    try {
      const response = await safeHttpFetch(`http://127.0.0.1:${address.port}/health`, "HTTP check");
      expect(response.status).toBe(204);
      process.env.CURSOR_APP_ID = "published-app";
      await expect(safeHttpFetch(`http://127.0.0.1:${address.port}/health`, "HTTP check")).rejects.toThrow(/private or local/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("saves an issue note under the signed-in account", async () => {
    const actor = await currentActor();
    const issue = (await sql<{ id: string }>("select id from issues where workspace_id = $1 order by number limit 1", [
      actor.workspaceId,
    ]))[0];
    const people = await sql<{ id: string }>("select id from people where workspace_id = $1 limit 1", [actor.workspaceId]);
    const response = await addNote(
      new Request("http://gildline.test/api/issues/note", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Checked by the signed-in account.", authorId: people[0]?.id ?? "person-ada" }),
      }),
      { params: Promise.resolve({ id: issue.id }) },
    );
    expect(response.status).toBe(201);
    const note = (await response.json()) as { authorId: string; authorName: string };
    expect(note.authorId).toBe(actor.userId);
    expect(note.authorName).toBe(actor.name);
  });

  it("keeps sign-up and sign-in limits in the shared database", async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await assertSignupAllowed("203.0.113.10");
    }
    await expect(assertSignupAllowed("203.0.113.10")).rejects.toBeInstanceOf(RateLimitError);
    const stored = await sql<{ count: number }>(
      "select count(*)::int as count from auth_rate_events where kind = 'signup' and rate_key = '203.0.113.10'",
    );
    expect(Number(stored[0]?.count ?? 0)).toBe(10);

    const email = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await expect(signIn(email, "wrong-password")).rejects.toThrow(/not correct/);
    }
    const failures = await sql<{ count: number }>(
      "select count(*)::int as count from auth_rate_events where kind = 'login'",
    );
    expect(Number(failures[0]?.count ?? 0)).toBe(8);
    await expect(signIn(email, "password1")).rejects.toBeInstanceOf(RateLimitError);
  });

  it("asks for a session only on workshop and API paths", () => {
    expect(isPublicPath("/pricing")).toBe(true);
    expect(requiresSession("/projects")).toBe(true);
    expect(requiresSession("/api/projects")).toBe(true);
    expect(requiresSession("/this-page-is-missing")).toBe(false);
    expect(requiresSession("/pricing")).toBe(false);
  });

  it("ignores a visitor-supplied forwarded address unless the published proxy is trusted", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.20, 203.0.113.40" });
    expect(signupClientKey(headers, false)).toBe("local");
    expect(signupClientKey(headers, true)).toBe("203.0.113.40");
    expect(signupClientKey(new Headers({ "x-forwarded-for": "198.51.100.20" }), true)).toBe("198.51.100.20");
    expect(signupClientKey(new Headers(), true)).toBe("local");
  });

  it("leaves session token checks to the page and API handlers", async () => {
    const proxy = await readFile(path.join(process.cwd(), "src/proxy.ts"), "utf8");
    expect(proxy).not.toContain("actorFromSessionToken");
    expect(proxy).toContain("gildline_session");
    const layout = await readFile(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("loadActorFromRequest");
    expect(layout).toContain("requiresSession");
  });

  it("accepts only a session token that the database still recognizes", async () => {
    expect(await actorFromSessionToken("not-a-real-session")).toBeNull();
    const actor = await signUp({
      email: `session-${crypto.randomUUID()}@example.com`,
      name: "Session Check",
      password: "password1",
    });
    const token = await createSession(actor.userId);
    expect((await actorFromSessionToken(token))?.userId).toBe(actor.userId);
    await sql("delete from sessions where user_id = $1", [actor.userId]);
    expect(await actorFromSessionToken(token)).toBeNull();
  });

  it("still creates the account when sample repository setup cannot finish", async () => {
    const previous = process.env.GILDLINE_DATA_ROOT;
    const blocked = path.join(tmpdir(), `gildline-blocked-${crypto.randomUUID()}`);
    await writeFile(blocked, "not a directory");
    process.env.GILDLINE_DATA_ROOT = blocked;
    try {
      const actor = await signUp({
        email: `signup-${crypto.randomUUID()}@example.com`,
        name: "Signup Check",
        password: "password1",
      });
      expect(actor.email).toContain("@example.com");
      const users = await sql<{ id: string }>("select id from users where id = $1", [actor.userId]);
      expect(users).toHaveLength(1);
    } finally {
      process.env.GILDLINE_DATA_ROOT = previous;
    }
  });
});

async function legacyHash(secret: string): Promise<string> {
  const { randomBytes, scrypt } = await import("node:crypto");
  const { promisify } = await import("node:util");
  const salt = randomBytes(16).toString("hex");
  const derived = (await promisify(scrypt)(secret, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}
