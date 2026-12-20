import { createServer } from "node:http";
import net from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAccessToken, signUp } from "../src/lib/accounts";
import { currentActor } from "../src/lib/actor";
import { deliverFiring, listDeliveries, saveChannel } from "../src/lib/delivery";
import { deployRun, readDeployedFile } from "../src/lib/deploy";
import { storePackage } from "../src/lib/packages";
import { createRepository, repoDiskPath, runGit } from "../src/lib/repos";
import { scanRepository } from "../src/lib/scan";
import { closeDb, sql } from "../src/lib/db";
import { enqueueBuild, saveBuildDefinition, waitForBuild } from "../src/lib/builds";
import { getProjectByKey, getRun, resetReadyForTests } from "../src/lib/store";
import { writeFile } from "node:fs/promises";

afterEach(async () => {
  delete process.env.GILDLINE_ALERT_DELIVERY;
  delete process.env.GILDLINE_DEPLOY_TARGET;
  delete process.env.GILDLINE_SMTP_HOST;
  delete process.env.GILDLINE_OSV_URL;
  delete process.env.GILDLINE_PACKAGE_MAX_MB;
  process.env.GILDLINE_VULN_DB = "off";
  await closeDb();
  resetReadyForTests();
});

describe("finished limits", () => {
  it("copies a release to a configured directory and rejects a path outside the release", async () => {
    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({ name: "remote-ship", summary: "Remote deploy", projectId: project!.id });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-remote-"));
    const remote = await mkdtemp(path.join(tmpdir(), "gildline-target-"));
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "index.html"), "<h1>Remote harbor</h1>\n");
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Add the page"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);
      await saveBuildDefinition({ repositoryId: repo.id, steps: "test -f index.html", timeoutSeconds: 20, allowNetwork: false });
      const runId = await enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" });
      await waitForBuild(runId, 25000);
      expect((await getRun(runId))?.status).toBe("passed");
      process.env.GILDLINE_DEPLOY_TARGET = remote;
      const deployed = await deployRun({ runId, environment: "test" });
      const slug = (await sql<{ slug: string }>("select slug from workspaces where id = $1", [repo.workspaceId]))[0].slug;
      const copied = await readFile(path.join(remote, slug, project!.key, "test", "index.html"), "utf8");
      expect(copied).toContain("Remote harbor");
      expect(deployed.url).toContain("/releases/");
      expect(await readDeployedFile(repo.workspaceId, project!.key, "test", "../secret")).toBeNull();
      process.env.GILDLINE_DEPLOY_TARGET = `${remote}/../outside`;
      await expect(deployRun({ runId, environment: "test" })).rejects.toThrow(/absolute/);
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(remote, { recursive: true, force: true });
    }
  });

  it("records a live vulnerability result from a local database and keeps the bundled list when the database is off", async () => {
    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({ name: "vuln-ship", summary: "Scan", projectId: project!.id });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-vuln-"));
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      request.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          queries?: Array<{ package?: { name?: string } }>;
        };
        const nested = body.queries?.some((query) => query.package?.name === "nested-lib");
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            results: (body.queries ?? []).map((query) =>
              query.package?.name === "nested-lib" && nested
                ? { vulns: [{ id: "GILD-1", summary: "Local test advisory." }] }
                : { vulns: [] },
            ),
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "package.json"), JSON.stringify({ name: "vuln-ship", dependencies: { leftpad: "1.0.0" } }));
      await writeFile(
        path.join(work, "package-lock.json"),
        JSON.stringify({
          packages: {
            "node_modules/leftpad/node_modules/nested-lib": { version: "1.0.0" },
          },
        }),
      );
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Add package"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);

      process.env.GILDLINE_VULN_DB = "on";
      process.env.GILDLINE_OSV_URL = `http://127.0.0.1:${port}`;
      const live = await scanRepository(repo.id, "main");
      expect(live.checks).toContain("vulnerability database was queried");
      expect(live.findings.some((finding) => finding.message.includes("GILD-1"))).toBe(true);

      process.env.GILDLINE_VULN_DB = "off";
      const offline = await scanRepository(repo.id, "main");
      expect(offline.checks).toContain("live vulnerability database was not queried");
    } finally {
      server.close();
      await rm(work, { recursive: true, force: true });
    }
  });

  it("stores a package through the size limit and serves it to a workshop token", async () => {
    const stored = await storePackage({
      name: "harbor-cli",
      version: "2.0.0",
      kind: "package",
      filename: "harbor-cli-2.0.0.tgz",
      body: Buffer.from("tarball-bytes"),
    });
    expect(stored.sizeBytes).toBe(13);
    const actor = await currentActor();
    const token = await createAccessToken(actor.userId, "registry");
    const slug = actor.workspaceSlug;
    const { GET } = await import("../src/app/npm/[workspace]/[[...path]]/route");
    const denied = await GET(new Request(`http://gildline.test/npm/${slug}/harbor-cli`), {
      params: Promise.resolve({ workspace: slug, path: ["harbor-cli"] }),
    });
    expect(denied.status).toBe(401);
    const allowed = await GET(
      new Request(`http://gildline.test/npm/${slug}/harbor-cli`, { headers: { authorization: `Bearer ${token.token}` } }),
      { params: Promise.resolve({ workspace: slug, path: ["harbor-cli"] }) },
    );
    expect(allowed.status).toBe(200);
    const document = (await allowed.json()) as { versions: Record<string, { dist: { tarball: string } }> };
    expect(document.versions["2.0.0"]?.dist.tarball).toContain("/npm/");

    await storePackage({
      name: "@harbor/cli",
      version: "1.0.0",
      kind: "package",
      filename: "harbor-cli-1.0.0.tgz",
      body: Buffer.from("scoped-bytes"),
    });
    const scoped = await GET(
      new Request(`http://gildline.test/npm/${slug}/@harbor/cli`, { headers: { authorization: `Bearer ${token.token}` } }),
      { params: Promise.resolve({ workspace: slug, path: ["@harbor", "cli"] }) },
    );
    expect(scoped.status).toBe(200);

    const outsider = await signUp({
      email: `outsider-${crypto.randomUUID()}@example.com`,
      name: "Other Owner",
      password: "password1",
    });
    const foreign = await createAccessToken(outsider.userId, "registry");
    const blocked = await GET(
      new Request(`http://gildline.test/npm/${slug}/harbor-cli`, { headers: { authorization: `Bearer ${foreign.token}` } }),
      { params: Promise.resolve({ workspace: slug, path: ["harbor-cli"] }) },
    );
    expect(blocked.status).toBe(401);
  });

  it("rejects a duplicate package version and a file over the configured size", async () => {
    await storePackage({
      name: "harbor-cli",
      version: "3.0.0",
      kind: "package",
      filename: "harbor-cli-3.0.0.tgz",
      body: Buffer.from("first"),
    });
    await expect(
      storePackage({
        name: "harbor-cli",
        version: "3.0.0",
        kind: "package",
        filename: "harbor-cli-3.0.0.tgz",
        body: Buffer.from("second"),
      }),
    ).rejects.toThrow(/already stored/);
    process.env.GILDLINE_PACKAGE_MAX_MB = "1";
    await expect(
      storePackage({
        name: "harbor-cli",
        version: "3.0.1",
        kind: "package",
        filename: "harbor-cli-3.0.1.tgz",
        body: Buffer.alloc(1_000_001),
      }),
    ).rejects.toThrow(/larger/);
  });

  it("sends email only to a local SMTP receiver when live delivery and SMTP are both set", async () => {
    const received: string[] = [];
    const server = net.createServer((socket) => {
      socket.write("220 local smtp\r\n");
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += String(chunk);
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.startsWith("EHLO")) socket.write("250 local\r\n");
          else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) socket.write("250 ok\r\n");
          else if (line === "DATA") socket.write("354 go\r\n");
          else if (line === ".") {
            socket.write("250 stored\r\n");
          } else if (line.startsWith("QUIT")) socket.write("221 bye\r\n");
          else if (line && !line.startsWith("From:") && !line.startsWith("To:") && !line.startsWith("Subject:") && line !== "") {
            received.push(line);
          }
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      await saveChannel({ kind: "email", label: "Owner", destination: "ada@example.com", secret: "" });
      process.env.GILDLINE_ALERT_DELIVERY = "live";
      process.env.GILDLINE_SMTP_HOST = "127.0.0.1";
      process.env.GILDLINE_SMTP_PORT = String(port);
      process.env.GILDLINE_SMTP_FROM = "alerts@example.com";
      process.env.GILDLINE_SMTP_STARTTLS = "false";
      await deliverFiring("firing-mail", "Harbor checkout is failing");
      const deliveries = await listDeliveries();
      expect(deliveries[0]?.status).toBe("sent");
      expect(received).toContain("Harbor checkout is failing");
    } finally {
      server.close();
    }
  });
});
