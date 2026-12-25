import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { POST as addNote } from "../src/app/api/issues/[id]/notes/route";
import { POST as gitHttp } from "../src/app/git/[workspace]/[repo]/[[...path]]/route";
import { GET as readPublishedPage } from "../src/app/pages/[workspace]/[site]/[[...path]]/route";
import { GET as readRelease } from "../src/app/releases/[workspace]/[project]/[environment]/[[...path]]/route";
import { addMember, createAccessToken, ensureHostedUser, revokeAccessToken, signIn, signUp } from "../src/lib/accounts";
import { enqueueBuild, saveBuildDefinition, waitForBuild } from "../src/lib/builds";
import { currentActor, currentWorkspaceId, setFallbackActor } from "../src/lib/actor";
import { copyReleaseTree } from "../src/lib/copy-tree";
import { dataRoot } from "../src/lib/data-root";
import { closeDb, sql } from "../src/lib/db";
import { deployRoot, deployRun, readDeployedFile } from "../src/lib/deploy";
import { gitBackendEnv, gitBodyDecision, MAX_GIT_BODY_BYTES } from "../src/lib/git-http";
import { assertSafeHttpUrl, assertSlackWebhook, blockedAddress, MAX_OUTBOUND_BODY_BYTES, safeHttpFetch } from "../src/lib/outbound";
import { publicKeySignatureValid, sshGitEnv, sshPublicKeyAuth, startSshGitServer } from "../src/lib/ssh-git";
import { addSshKey } from "../src/lib/ssh-keys";
import { Client, utils } from "ssh2";
import { assertSignupAllowed, signupClientKey } from "../src/lib/rate-limit";
import { hashSecret, verifySecret } from "../src/lib/password";
import { RateLimitError, resetRateLimitsForTests } from "../src/lib/rate-limit";
import { safeNextPath } from "../src/lib/redirect";
import { POST as createReviewRoute } from "../src/app/api/reviews/route";
import { POST as saveSiteRoute } from "../src/app/api/sites/route";
import { POST as scanRoute } from "../src/app/api/scans/route";
import { POST as buildRoute } from "../src/app/api/repos/[name]/build/route";
import { reviewDiff } from "../src/lib/diffs";
import { assertGitRef, assertRepoPath } from "../src/lib/git-ref";
import { mergeBranch } from "../src/lib/protect";
import { createRepository, listCommits, listTree, readBlob, repoDiskPath, resolveCommit, runGit } from "../src/lib/repos";
import { scanRepository } from "../src/lib/scan";
import { publishSite, MAX_PUBLISH_FILE_BYTES, MAX_PUBLISH_FILES, readPublishedSite, saveSite, siteRoot } from "../src/lib/sites";
import { POSTGRES_ROW_LIMIT, querySource, saveSource } from "../src/lib/sources";
import { sendSmtpMail, smtpDataBody, smtpEnvelopeAddress, smtpSubject } from "../src/lib/smtp";
import { createReview, getProjectByKey } from "../src/lib/store";
import { isPublicPath, requiresSession } from "../src/lib/public-paths";
import { isInside } from "../src/lib/safe-path";
import { actorFromSessionToken, createSession, sessionCookie } from "../src/lib/session";
import { PUBLISHED_SITE_CSP, publishedSiteHeaders } from "../src/lib/sites";
import { getRun, resetReadyForTests, resetSampleWorkshop } from "../src/lib/store";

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
    await expect(assertSafeHttpUrl("http://100.64.0.1/health", "HTTP check")).rejects.toThrow(/private or local/);
    expect(blockedAddress("100.64.0.1")).toBe(true);
    expect(() => assertSlackWebhook("https://example.com/hook")).toThrow(/Slack/);
    expect(() => assertSlackWebhook("https://hooks.slack.com/services/T000/B000/TEST")).not.toThrow();
  });

  it("rejects IPv4-mapped IPv6 metadata and private addresses", async () => {
    expect(new URL("http://[::ffff:169.254.169.254]/").hostname).toBe("[::ffff:a9fe:a9fe]");
    expect(blockedAddress("::ffff:a9fe:a9fe")).toBe(true);
    expect(blockedAddress("::ffff:169.254.169.254")).toBe(true);
    expect(blockedAddress("0:0:0:0:0:ffff:a9fe:a9fe")).toBe(true);
    await expect(assertSafeHttpUrl("http://[::ffff:169.254.169.254]/", "HTTP check")).rejects.toThrow(/private or local/);

    process.env.CURSOR_APP_ID = "published-app";
    expect(blockedAddress("::ffff:7f00:1")).toBe(true);
    expect(blockedAddress("::ffff:a00:1")).toBe(true);
    expect(blockedAddress("::7f00:1")).toBe(true);
    await expect(assertSafeHttpUrl("http://[::ffff:127.0.0.1]/", "HTTP check")).rejects.toThrow(/private or local/);
    await expect(assertSafeHttpUrl("http://[::ffff:10.0.0.1]/", "HTTP check")).rejects.toThrow(/private or local/);
    await expect(assertSafeHttpUrl("http://100.64.0.1/health", "HTTP check")).rejects.toThrow(/private or local/);
  });

  it("stops an outbound response that is larger than the buffer limit", async () => {
    const server = createServer((_request, response) => {
      response.statusCode = 200;
      response.end(Buffer.alloc(MAX_OUTBOUND_BODY_BYTES + 1, 97));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    try {
      await expect(safeHttpFetch(`http://127.0.0.1:${address.port}/large`, "HTTP check")).rejects.toThrow(/too large/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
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

describe("release files, symlinks, and git http", () => {
  it("serves a deployed release with the published-site sandbox policy", async () => {
    const actor = await currentActor();
    const root = deployRoot(actor.workspaceId, "harbor", "test");
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "index.html"), "<!doctype html><h1>Release</h1><script>alert(1)</script>");
    await writeFile(path.join(root, "mark.svg"), "<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    const page = await readRelease(new Request("http://gildline.test/releases"), {
      params: Promise.resolve({ workspace: actor.workspaceSlug, project: "harbor", environment: "test", path: ["index.html"] }),
    });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Release");
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("content-security-policy")).toBe(PUBLISHED_SITE_CSP);
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(PUBLISHED_SITE_CSP).not.toContain("allow-scripts");
    expect(PUBLISHED_SITE_CSP).not.toContain("allow-same-origin");

    const image = await readRelease(new Request("http://gildline.test/releases"), {
      params: Promise.resolve({ workspace: actor.workspaceSlug, project: "harbor", environment: "test", path: ["mark.svg"] }),
    });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toContain("image/svg+xml");
    expect(image.headers.get("content-security-policy")).toBe(publishedSiteHeaders("image/svg+xml")["content-security-policy"]);

    const config = await readFile(path.join(process.cwd(), "next.config.ts"), "utf8");
    expect(config).toContain('source: "/releases/:path*"');
    expect(config).toContain(PUBLISHED_SITE_CSP);
  });

  it("returns 401 when the release request has no signed-in session", async () => {
    setFallbackActor(null);
    const response = await readRelease(
      new Request("http://gildline.test/releases", { headers: { cookie: "gildline_session=expired" } }),
      { params: Promise.resolve({ workspace: "missing", project: "harbor", environment: "test", path: ["index.html"] }) },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in required" });
  });

  it("does not read a symlink from a deployment or a published site", async () => {
    const actor = await currentActor();
    const outside = path.join(tmpdir(), `gildline-secret-${crypto.randomUUID()}`);
    await writeFile(outside, "secret token");
    const root = deployRoot(actor.workspaceId, "harbor", "test");
    await mkdir(path.join(root, "docs"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "<h1>Safe</h1>");
    await symlink(outside, path.join(root, "leak.html"));
    await symlink(path.join(root, "index.html"), path.join(root, "alias.html"));
    await symlink("/etc", path.join(root, "etc"));
    expect(await readDeployedFile(actor.workspaceId, "harbor", "test", "leak.html")).toBeNull();
    expect(await readDeployedFile(actor.workspaceId, "harbor", "test", "alias.html")).toBeNull();
    expect(await readDeployedFile(actor.workspaceId, "harbor", "test", "etc/passwd")).toBeNull();
    expect(await readDeployedFile(actor.workspaceId, "harbor", "test", "../secret")).toBeNull();
    expect((await readDeployedFile(actor.workspaceId, "harbor", "test", "index.html"))?.body.toString()).toContain("Safe");

    const repo = await createRepository({ name: "symlink-site", summary: "Static pages", projectId: null });
    const site = await saveSite({ repositoryId: repo.id, name: "symlink-site", branch: "main", folder: "" });
    const siteDir = siteRoot(actor.workspaceId, site.name);
    await mkdir(siteDir, { recursive: true });
    await writeFile(path.join(siteDir, "index.html"), "<h1>Published</h1>");
    await symlink(outside, path.join(siteDir, "leak.html"));
    await sql("update sites set published = true where id = $1", [site.id]);
    expect(await readPublishedSite(actor.workspaceSlug, site.name, "leak.html")).toBeNull();
    expect((await readPublishedSite(actor.workspaceSlug, site.name, "index.html"))?.body.toString()).toContain("Published");
    await rm(outside, { force: true });
  });

  it("copies release files without symbolic links and removes stale files", async () => {
    const source = await mkdtemp(path.join(tmpdir(), "gildline-copy-src-"));
    const target = await mkdtemp(path.join(tmpdir(), "gildline-copy-dst-"));
    try {
      await mkdir(path.join(source, "nested"), { recursive: true });
      await writeFile(path.join(source, "index.html"), "<h1>Copied</h1>");
      await writeFile(path.join(source, "nested", "ok.txt"), "ok");
      await symlink("/etc/passwd", path.join(source, "escape"));
      await symlink("/etc/passwd", path.join(source, "nested", "escape"));
      await writeFile(path.join(target, "stale.txt"), "old");
      await symlink("/etc/passwd", path.join(target, "old-link"));
      await copyReleaseTree(source, target);
      const names = await readdir(target);
      expect(names.sort()).toEqual(["index.html", "nested"]);
      expect(await readdir(path.join(target, "nested"))).toEqual(["ok.txt"]);
      expect((await lstat(path.join(target, "index.html"))).isSymbolicLink()).toBe(false);
      expect((await readFile(path.join(target, "index.html"), "utf8"))).toContain("Copied");
    } finally {
      await rm(source, { recursive: true, force: true });
      await rm(target, { recursive: true, force: true });
    }
  });

  it("drops a committed symlink when a build is saved and deployed", async () => {
    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({ name: "symlink-ship", summary: "Symlink deploy", projectId: project!.id });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-symlink-build-"));
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "index.html"), "<h1>Shipped</h1>\n");
      await symlink("/etc/passwd", path.join(work, "escape"));
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Add a page and a link"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);
      await saveBuildDefinition({ repositoryId: repo.id, steps: "test -f index.html", timeoutSeconds: 20, allowNetwork: false });
      const runId = await enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" });
      await waitForBuild(runId, 25000);
      expect((await getRun(runId))?.status).toBe("passed");
      const artifactNames = await readdir(path.join(dataRoot(), "artifacts", runId));
      expect(artifactNames).toContain("index.html");
      expect(artifactNames).not.toContain("escape");
      expect(artifactNames).not.toContain(".git");

      await deployRun({ runId, environment: "test" });
      const deployed = deployRoot(repo.workspaceId, project!.key, "test");
      expect(await readdir(deployed)).not.toContain("escape");
      expect((await readDeployedFile(repo.workspaceId, project!.key, "test", "index.html"))?.body.toString()).toContain("Shipped");
      await symlink("/etc/passwd", path.join(deployed, "stale-link"));
      await writeFile(path.join(deployed, "stale.txt"), "old");
      expect(await readDeployedFile(repo.workspaceId, project!.key, "test", "stale-link")).toBeNull();
      await deployRun({ runId, environment: "test" });
      const after = await readdir(deployed);
      expect(after).not.toContain("stale-link");
      expect(after).not.toContain("stale.txt");
      expect(after).toContain("index.html");
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("limits a Git HTTP upload and keeps server secrets out of the git process", async () => {
    const tooLarge = await gitHttp(
      new Request("http://gildline.test/git/acme/app.git/git-receive-pack", {
        method: "POST",
        headers: { "content-length": String(MAX_GIT_BODY_BYTES + 1), "content-type": "application/x-git-receive-pack-request" },
        body: "pack",
      }),
      { params: Promise.resolve({ workspace: "acme", repo: "app.git", path: ["git-receive-pack"] }) },
    );
    expect(tooLarge.status).toBe(413);

    const traversal = await gitHttp(new Request("http://gildline.test/git/acme/app.git/info/refs"), {
      params: Promise.resolve({ workspace: "acme", repo: "app.git", path: ["..", "secret"] }),
    });
    expect(traversal.status).toBe(400);

    const control = await gitHttp(new Request("http://gildline.test/git/acme/app.git/info/refs"), {
      params: Promise.resolve({ workspace: "acme", repo: "app.git", path: ["info\nrefs"] }),
    });
    expect(control.status).toBe(400);
    expect(gitBodyDecision(null, MAX_GIT_BODY_BYTES + 1)).toBe("too-large");
    expect(gitBodyDecision("nope", 1)).toBe("invalid");
    expect(gitBodyDecision(String(MAX_GIT_BODY_BYTES), MAX_GIT_BODY_BYTES)).toBe("ok");

    process.env.GILDLINE_PAYPAL_CLIENT_SECRET = "server-secret";
    process.env.DATABASE_URL = "postgres://user:password@localhost/gildline";
    process.env.GILDLINE_AI_API_KEY = "model-key";
    try {
      const env = gitBackendEnv({
        projectRoot: "/tmp/gildline-repos",
        pathInfo: "/workspace/app.git/info/refs",
        method: "GET",
        query: "service=git-upload-pack",
        contentType: "",
        contentLength: 0,
        remoteUser: "ada@example.com",
      });
      expect(env.GIT_PROJECT_ROOT).toBe("/tmp/gildline-repos");
      expect(env.GIT_HTTP_EXPORT_ALL).toBe("1");
      expect(env.PATH_INFO).toBe("/workspace/app.git/info/refs");
      expect(env.REQUEST_METHOD).toBe("GET");
      expect(env.QUERY_STRING).toBe("service=git-upload-pack");
      expect(env.CONTENT_LENGTH).toBe("0");
      expect(env.REMOTE_USER).toBe("ada@example.com");
      expect(env.PATH).toBe(process.env.PATH);
      expect(env.GILDLINE_PAYPAL_CLIENT_SECRET).toBeUndefined();
      expect(env.DATABASE_URL).toBeUndefined();
      expect(env.GILDLINE_AI_API_KEY).toBeUndefined();
      expect(Object.keys(env).every((key) => ["PATH", "HOME", "TMPDIR", "GIT_PROJECT_ROOT", "GIT_HTTP_EXPORT_ALL", "PATH_INFO", "REQUEST_METHOD", "QUERY_STRING", "CONTENT_TYPE", "CONTENT_LENGTH", "REMOTE_USER"].includes(key))).toBe(true);
    } finally {
      delete process.env.GILDLINE_PAYPAL_CLIENT_SECRET;
      delete process.env.DATABASE_URL;
      delete process.env.GILDLINE_AI_API_KEY;
    }

    const source = await readFile(path.join(process.cwd(), "src/app/git/[workspace]/[repo]/[[...path]]/route.ts"), "utf8");
    expect(source).not.toContain("...process.env");
    expect(source).toContain("gitBackendEnv");
  });

  it("verifies SSH public-key signatures and keeps server secrets out of the git process", async () => {
    const pair = utils.generateKeyPairSync("ed25519");
    const privateKey = utils.parseKey(pair.private);
    const publicKey = utils.parseKey(pair.public);
    if (privateKey instanceof Error || publicKey instanceof Error) throw new Error("Could not parse the test SSH key");
    const blob = Buffer.from("gildline-ssh-auth");
    const signature = privateKey.sign(blob);
    const keyData = publicKey.getPublicSSH();

    expect(publicKeySignatureValid(keyData, signature, blob)).toBe(true);
    expect(publicKeySignatureValid(keyData, Buffer.alloc(signature.length), blob)).toBe(false);
    expect(sshPublicKeyAuth({ knownUser: "user-1", keyData })).toEqual({ accept: true, userId: "" });
    expect(sshPublicKeyAuth({ knownUser: "user-1", keyData, signature: Buffer.alloc(signature.length), blob })).toEqual({
      accept: false,
      userId: "",
    });
    expect(sshPublicKeyAuth({ knownUser: "user-1", keyData, signature, blob })).toEqual({ accept: true, userId: "user-1" });
    expect(sshPublicKeyAuth({ knownUser: null, keyData, signature, blob })).toEqual({ accept: false, userId: "" });

    const actor = await currentActor();
    await addSshKey(actor.userId, "security", pair.public);
    const port = await startSshGitServer(0);
    await expect(sshReady(port, pair.private)).resolves.toBe(true);
    const other = utils.generateKeyPairSync("ed25519");
    await expect(sshReady(port, other.private)).resolves.toBe(false);

    process.env.GILDLINE_PAYPAL_CLIENT_SECRET = "server-secret";
    process.env.DATABASE_URL = "postgres://user:password@localhost/gildline";
    process.env.GILDLINE_AI_API_KEY = "model-key";
    try {
      const env = sshGitEnv();
      expect(env.GILDLINE_PROTECTED_WRITE).toBe("");
      expect(env.PATH).toBe(process.env.PATH);
      expect(env.GILDLINE_PAYPAL_CLIENT_SECRET).toBeUndefined();
      expect(env.DATABASE_URL).toBeUndefined();
      expect(env.GILDLINE_AI_API_KEY).toBeUndefined();
      expect(Object.keys(env).every((key) => ["PATH", "HOME", "TMPDIR", "GILDLINE_PROTECTED_WRITE"].includes(key))).toBe(true);
    } finally {
      delete process.env.GILDLINE_PAYPAL_CLIENT_SECRET;
      delete process.env.DATABASE_URL;
      delete process.env.GILDLINE_AI_API_KEY;
    }

    const source = await readFile(path.join(process.cwd(), "src/lib/ssh-git.ts"), "utf8");
    expect(source).toContain("publicKeySignatureValid");
    expect(source).toContain("sshGitEnv");
    expect(source).not.toContain("...process.env");
  });

  it("rejects option-like Git refs and keeps published binary files intact", async () => {
    expect(() => assertGitRef("--output=/tmp/gildline-ref")).toThrow(/not valid/);
    expect(() => assertGitRef("-n1")).toThrow(/not valid/);
    expect(() => assertRepoPath("../secret")).toThrow(/not valid/);

    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({ name: "ref-guard", summary: "Ref guard", projectId: project!.id });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-ref-"));
    const marker = path.join(tmpdir(), `gildline-option-${crypto.randomUUID()}`);
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "index.html"), "<h1>Harbor</h1>\n");
      const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x80, 0x0a]);
      await writeFile(path.join(work, "logo.png"), binary);
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Add a page and an image"], work);
      await runGit(["checkout", "-b", "topic"], work);
      await writeFile(path.join(work, "index.html"), "<h1>Changed</h1>\n");
      await runGit(["add", "index.html"], work);
      await runGit(["commit", "-m", "Change the page"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main", "topic"], work);

      await expect(listCommits(repo, "--output=" + marker)).rejects.toThrow(/not valid/);
      await expect(listTree(repo, "-n1")).rejects.toThrow(/not valid/);
      await expect(readBlob(repo, "main", "../index.html")).rejects.toThrow(/not valid/);
      await expect(resolveCommit(repo, "--output=" + marker)).rejects.toThrow(/not valid/);
      await expect(mergeBranch(repo, "--output=" + marker, "main")).rejects.toThrow(/not valid/);
      await expect(mergeBranch(repo, "topic", "-n1")).rejects.toThrow(/not valid/);
      await expect(scanRepository(repo.id, "--output=" + marker)).rejects.toThrow(/not valid/);
      await expect(saveSite({ repositoryId: repo.id, name: "bad-site", branch: "--output=" + marker, folder: "" })).rejects.toThrow(
        /not valid/,
      );
      await expect(
        createReview({
          projectId: project!.id,
          title: "Bad target",
          summary: "",
          authorId: null,
          reviewerId: null,
          sourceRef: "topic",
          targetRef: "--output=" + marker,
          issueId: null,
        }),
      ).rejects.toThrow(/not valid/);

      const reviewResponse = await createReviewRoute(
        new Request("http://gildline.test/api/reviews", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            projectId: project!.id,
            title: "Option target",
            sourceRef: "topic",
            targetRef: "--output=" + marker,
          }),
        }),
      );
      expect(reviewResponse.status).toBe(400);

      const siteResponse = await saveSiteRoute(
        new Request("http://gildline.test/api/sites", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repositoryId: repo.id, name: "option-site", branch: "-n1", folder: "" }),
        }),
      );
      expect(siteResponse.status).toBe(400);

      const scanResponse = await scanRoute(
        new Request("http://gildline.test/api/scans", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repositoryId: repo.id, ref: "--output=" + marker }),
        }),
      );
      expect(scanResponse.status).toBe(400);

      await saveBuildDefinition({ repositoryId: repo.id, steps: "true", timeoutSeconds: 20, allowNetwork: false });
      const buildResponse = await buildRoute(
        new Request("http://gildline.test/api/repos/ref-guard/build", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ start: true, ref: "-n1" }),
        }),
        { params: Promise.resolve({ name: "ref-guard" }) },
      );
      expect(buildResponse.status).toBe(400);

      const stored = await createReview({
        projectId: project!.id,
        title: "Safe refs",
        summary: "",
        authorId: null,
        reviewerId: null,
        sourceRef: "topic",
        targetRef: "main",
        issueId: null,
      });
      await sql("update reviews set target_ref = $2 where id = $1", [stored.id, "--output=" + marker]);
      const diff = await reviewDiff(stored.id);
      expect(diff.files).toEqual([]);
      expect(diff.note).toMatch(/could not read/);

      const site = await saveSite({ repositoryId: repo.id, name: "binary-site", branch: "main", folder: "" });
      await publishSite(site.id);
      const slug = (await sql<{ slug: string }>("select slug from workspaces where id = $1", [repo.workspaceId]))[0].slug;
      const published = await readPublishedSite(slug, "binary-site", "logo.png");
      expect(published?.body.equals(binary)).toBe(true);

      await expect(readFile(marker)).rejects.toThrow();

      const wide = await createRepository({ name: "wide-site", summary: "Many files", projectId: null });
      const wideWork = await mkdtemp(path.join(tmpdir(), "gildline-wide-"));
      try {
        await runGit(["init", "-b", "main"], wideWork);
        await runGit(["config", "user.email", "ada@example.com"], wideWork);
        await runGit(["config", "user.name", "Ada Voss"], wideWork);
        for (let index = 0; index < MAX_PUBLISH_FILES + 1; index += 1) {
          await writeFile(path.join(wideWork, `file-${index}.txt`), "x");
        }
        await runGit(["add", "."], wideWork);
        await runGit(["commit", "-m", "Add too many files"], wideWork);
        await runGit(["remote", "add", "gildline", repoDiskPath(wide.workspaceId, wide.name)], wideWork);
        await runGit(["push", "gildline", "main"], wideWork);
        const wideSite = await saveSite({ repositoryId: wide.id, name: "wide-site", branch: "main", folder: "" });
        await expect(publishSite(wideSite.id)).rejects.toThrow(/too many files/);
      } finally {
        await rm(wideWork, { recursive: true, force: true });
      }

      const heavy = await createRepository({ name: "heavy-site", summary: "Large file", projectId: null });
      const heavyWork = await mkdtemp(path.join(tmpdir(), "gildline-heavy-"));
      try {
        await runGit(["init", "-b", "main"], heavyWork);
        await runGit(["config", "user.email", "ada@example.com"], heavyWork);
        await runGit(["config", "user.name", "Ada Voss"], heavyWork);
        await writeFile(path.join(heavyWork, "big.bin"), Buffer.alloc(MAX_PUBLISH_FILE_BYTES + 1, 7));
        await runGit(["add", "."], heavyWork);
        await runGit(["commit", "-m", "Add a large file"], heavyWork);
        await runGit(["remote", "add", "gildline", repoDiskPath(heavy.workspaceId, heavy.name)], heavyWork);
        await runGit(["push", "gildline", "main"], heavyWork);
        const heavySite = await saveSite({ repositoryId: heavy.id, name: "heavy-site", branch: "main", folder: "" });
        await expect(publishSite(heavySite.id)).rejects.toThrow(/too large/);
      } finally {
        await rm(heavyWork, { recursive: true, force: true });
      }
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(marker, { force: true });
    }
  });

  it("bounds PostgreSQL queries and drops a saved secret when the endpoint changes", { timeout: 15000 }, async () => {
    await saveSource({
      name: "bound-db",
      kind: "postgres",
      endpoint: "127.0.0.1",
      secret: "gildline",
      databaseName: "gildline_source",
      username: "gildline",
    });
    const many = await querySource("bound-db", `select generate_series(1, ${POSTGRES_ROW_LIMIT + 25}) as n`);
    expect(many.status).toBe("Queried PostgreSQL.");
    expect(many.rows).toHaveLength(POSTGRES_ROW_LIMIT);

    const slow = await querySource("bound-db", "select pg_sleep(8)");
    expect(slow.status).toMatch(/did not run/);
    expect(slow.rows).toHaveLength(0);

    await saveSource({
      name: "bound-db",
      kind: "postgres",
      endpoint: "127.0.0.1",
      secret: "",
      databaseName: "gildline_source",
      username: "gildline",
    });
    const kept = await sql<{ secret: string }>("select secret from data_sources where name = 'bound-db'");
    expect(kept[0]?.secret).toBe("gildline");

    await saveSource({
      name: "bound-db",
      kind: "postgres",
      endpoint: "127.0.0.2",
      secret: "",
      databaseName: "gildline_source",
      username: "gildline",
    });
    const cleared = await sql<{ secret: string; endpoint: string }>("select secret, endpoint from data_sources where name = 'bound-db'");
    expect(cleared[0]?.endpoint).toBe("127.0.0.2");
    expect(cleared[0]?.secret).toBe("");
  });

  it("rejects SMTP header injection and normalizes the message body", async () => {
    expect(() => smtpEnvelopeAddress("alerts@example.com\r\nBcc: evil@example.com", "From")).toThrow(/not a valid/);
    expect(() => smtpEnvelopeAddress("alerts@example.com>", "To")).toThrow(/not a valid/);
    expect(smtpSubject("Ready\r\nBcc: evil@example.com")).toBe("Ready Bcc: evil@example.com");
    expect(smtpDataBody("hello\n.hidden\rstill")).toBe("hello\r\n..hidden\r\nstill");
    await expect(
      sendSmtpMail(
        {
          host: "127.0.0.1",
          port: 1,
          user: "",
          pass: "",
          from: "alerts@example.com\nBcc: evil@example.com",
          secure: false,
          startTls: false,
        },
        "ops@example.com",
        "Alert",
        "body",
      ),
    ).rejects.toThrow(/not a valid/);
  });

  it("removes a fallback deploy checkout so the same build can be deployed again", async () => {
    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({ name: "redeploy-ship", summary: "Redeploy", projectId: project!.id });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-redeploy-"));
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "index.html"), "<h1>Again</h1>\n");
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Add a page"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);
      await saveBuildDefinition({ repositoryId: repo.id, steps: "test -f index.html", timeoutSeconds: 20, allowNetwork: false });
      const runId = await enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" });
      await waitForBuild(runId, 25000);
      expect((await getRun(runId))?.status).toBe("passed");
      await rm(path.join(dataRoot(), "artifacts", runId), { recursive: true, force: true });

      await deployRun({ runId, environment: "test" });
      await deployRun({ runId, environment: "live" });
      expect((await readDeployedFile(repo.workspaceId, project!.key, "live", "index.html"))?.body.toString()).toContain("Again");
      const leftovers = await readdir(path.join(dataRoot(), "deploys", "checkout")).catch(() => []);
      expect(leftovers.some((name) => name === runId || name.startsWith(`${runId}-`))).toBe(false);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

function sshReady(port: number, key: string): Promise<boolean> {
  return new Promise((resolve) => {
    const client = new Client();
    const finish = (ok: boolean) => {
      client.end();
      resolve(ok);
    };
    client.on("ready", () => finish(true));
    client.on("error", () => finish(false));
    try {
      client.connect({
        host: "127.0.0.1",
        port,
        username: "git",
        privateKey: key,
        readyTimeout: 5000,
      });
    } catch {
      finish(false);
    }
  });
}

async function legacyHash(secret: string): Promise<string> {
  const { randomBytes, scrypt } = await import("node:crypto");
  const { promisify } = await import("node:util");
  const salt = randomBytes(16).toString("hex");
  const derived = (await promisify(scrypt)(secret, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}
