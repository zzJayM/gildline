import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { signUp } from "../src/lib/accounts";
import { setFallbackActor } from "../src/lib/actor";
import { saveBoard, grantBoard, getBoard, importExample, createFolder } from "../src/lib/boards";
import { enqueueBuild, saveBuildDefinition, waitForBuild } from "../src/lib/builds";
import { deliverFiring, listDeliveries, saveChannel } from "../src/lib/delivery";
import { deployRun, readDeployedFile } from "../src/lib/deploy";
import { addReviewComment, listReviewComments, mergeReview, reviewDiff } from "../src/lib/diffs";
import { runExplore } from "../src/lib/explore";
import { storePackage, readPackage } from "../src/lib/packages";
import { saveBranchRule } from "../src/lib/protect";
import { createRepository, repoDiskPath, runGit } from "../src/lib/repos";
import { scanRepository } from "../src/lib/scan";
import { publishSite, readPublishedSite, saveSite } from "../src/lib/sites";
import { querySource, saveSource } from "../src/lib/sources";
import { addSshKey } from "../src/lib/ssh-keys";
import { startSshGitServer } from "../src/lib/ssh-git";
import { getTrace, recordTrace } from "../src/lib/traces";
import { closeDb, sql } from "../src/lib/db";
import { routeId } from "../src/lib/route-id";
import { createReview, getProjectByKey, getReview, getRun, resetReadyForTests, updateReview } from "../src/lib/store";
import { spawn, spawnSync } from "node:child_process";

afterEach(async () => {
  await closeDb();
  resetReadyForTests();
});

function runClone(args: string[], sshCommand: string): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("git", args, {
      env: { ...process.env, GIT_SSH_COMMAND: sshCommand },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });
}

async function pushRepo(name: string, files: Record<string, string>, branch = "main") {
  const project = await getProjectByKey("HARBOR");
  const repo = await createRepository({ name, summary: "Capability test", projectId: project!.id });
  const work = await mkdtemp(path.join(tmpdir(), "gildline-cap-"));
  await runGit(["init", "-b", "main"], work);
  await runGit(["config", "user.email", "ada@example.com"], work);
  await runGit(["config", "user.name", "Ada Voss"], work);
  for (const [file, body] of Object.entries(files)) {
    await writeFile(path.join(work, file), body);
  }
  await runGit(["add", "."], work);
  await runGit(["commit", "-m", "Add files"], work);
  if (branch !== "main") {
    await runGit(["checkout", "-b", branch], work);
    await writeFile(path.join(work, "change.txt"), "changed\n");
    await runGit(["add", "change.txt"], work);
    await runGit(["commit", "-m", "Change a line"], work);
  }
  await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
  await runGit(["push", "gildline", "main"], work);
  if (branch !== "main") await runGit(["push", "gildline", branch], work);
  return { repo, work, project: project! };
}

describe("reviews, protection, and scans", () => {
  it("shows a line diff, stores a line comment, and blocks a direct push to a protected branch", async () => {
    const { repo, work, project } = await pushRepo("review-diff", { "app.js": "export const n = 1;\n" }, "topic");
    try {
      const review = await createReview({
        projectId: project.id,
        title: "Change the topic",
        summary: "Adds a file",
        authorId: null,
        reviewerId: null,
        sourceRef: "topic",
        targetRef: "main",
        issueId: null,
      });
      const storedId = `${review.id}:sample`;
      await sql("update reviews set id = $2 where id = $1", [review.id, storedId]);
      expect(routeId(encodeURIComponent(storedId))).toBe(storedId);
      expect((await getReview(encodeURIComponent(storedId)))?.title).toBe("Change the topic");
      const diff = await reviewDiff(storedId);
      expect(diff.files.some((file) => file.path === "change.txt")).toBe(true);
      await addReviewComment({ reviewId: storedId, path: "change.txt", line: 1, body: "Please keep this short." });
      expect((await listReviewComments(storedId))[0]?.body).toContain("short");

      await saveBranchRule({ repositoryId: repo.id, branch: "main", protectPushes: true, requiredApprovals: 1 });
      await runGit(["checkout", "main"], work);
      await writeFile(path.join(work, "app.js"), "export const n = 2;\n");
      await runGit(["add", "app.js"], work);
      await runGit(["commit", "-m", "Direct change"], work);
      await expect(runGit(["push", "gildline", "main"], work)).rejects.toThrow(/protected/);

      await expect(mergeReview(storedId)).rejects.toThrow(/approval/);
      await updateReview(storedId, "approved");
      const commit = await mergeReview(storedId);
      expect(commit).toMatch(/^[0-9a-f]+$/);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("reports a committed secret and uses the bundled advisory list when the live database is off", async () => {
    const { repo, work } = await pushRepo("scan-me", {
      "package.json": JSON.stringify({ name: "scan-me", dependencies: { lodash: "4.17.20" } }),
      "leak.env": "password = \"super-secret-value\"\n",
    });
    try {
      const scan = await scanRepository(repo.id, "main");
      expect(scan.findings.some((finding) => finding.kind === "secret")).toBe(true);
      expect(scan.findings.some((finding) => finding.kind === "dependency")).toBe(true);
      expect(scan.checks).toContain("live vulnerability database was not queried");
      expect(scan.summary).not.toMatch(/found nothing/i);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

describe("releases, packages, sites, and ssh", () => {
  it("deploys a passed build, stores a package, and publishes a site", async () => {
    const { repo, work, project } = await pushRepo("ship-me", {
      "index.html": "<h1>Harbor live</h1>\n",
      "README.md": "ship\n",
    });
    try {
      await saveBuildDefinition({
        repositoryId: repo.id,
        steps: "test -f index.html",
        timeoutSeconds: 20,
        allowNetwork: false,
      });
      const runId = await enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" });
      await waitForBuild(runId, 25000);
      expect((await getRun(runId))?.status).toBe("passed");
      const deployed = await deployRun({ runId, environment: "test" });
      const file = await readDeployedFile(repo.workspaceId, project.key, "test", "index.html");
      expect(file?.body.toString("utf8")).toContain("Harbor live");
      expect(deployed.url).toContain("/releases/");

      const stored = await storePackage({
        name: "harbor-lib",
        version: "1.0.0",
        kind: "package",
        filename: "harbor-lib.tgz",
        body: Buffer.from("package-bytes"),
      });
      expect((await readPackage(stored.id))?.body.toString("utf8")).toBe("package-bytes");
      const image = await storePackage({
        name: "harbor-image",
        version: "1.0.0",
        kind: "image",
        filename: "harbor-image.tar",
        body: Buffer.from('password = "super-secret-value"\n'),
      });
      expect(image.scanSummary).toContain("image finding");
      expect(image.scanSummary).toContain("live vulnerability database was not queried");

      const site = await saveSite({ repositoryId: repo.id, name: "harbor-site", branch: "main", folder: "" });
      await publishSite(site.id);
      const actorSlug = (await sql<{ slug: string }>("select slug from workspaces where id = $1", [repo.workspaceId]))[0].slug;
      const page = await readPublishedSite(actorSlug, "harbor-site", "index.html");
      expect(page?.body.toString("utf8")).toContain("Harbor live");
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("clones a repository over SSH with a saved key", async () => {
    const { repo, work } = await pushRepo("ssh-me", { "README.md": "ssh\n" });
    const keyDir = await mkdtemp(path.join(tmpdir(), "gildline-key-"));
    try {
      const keyPath = path.join(keyDir, "id_ed25519");
      const made = spawnSync("ssh-keygen", ["-t", "ed25519", "-f", keyPath, "-N", "", "-q"], { encoding: "utf8" });
      expect(made.status).toBe(0);
      const user = await sql<{ id: string }>("select id from users where name = 'Test Owner'");
      await addSshKey(user[0].id, "test", await readFile(`${keyPath}.pub`, "utf8"));
      const port = await startSshGitServer(0);
      const clone = path.join(keyDir, "clone");
      const cloned = await runClone(
        ["clone", `ssh://git@127.0.0.1:${port}/${(await sql<{ slug: string }>("select slug from workspaces where id = $1", [repo.workspaceId]))[0].slug}/ssh-me.git`, clone],
        `ssh -i ${keyPath} -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null`,
      );
      expect(cloned.code, cloned.stderr).toBe(0);
      expect(await readFile(path.join(clone, "README.md"), "utf8")).toContain("ssh");
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(keyDir, { recursive: true, force: true });
    }
  });
});

describe("sources, alerts, traces, explore, and boards", () => {
  it("queries Prometheus and PostgreSQL, and says when a cloud source is not connected", async () => {
    const server = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ status: "success", data: { result: [{ metric: { job: "shop" }, value: [1, "1"] }] } }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      await saveSource({
        name: "shop-prom",
        kind: "prometheus",
        endpoint: `http://127.0.0.1:${port}`,
        secret: "",
        databaseName: "",
        username: "",
      });
      const prom = await querySource("shop-prom", "up");
      expect(prom.status).toContain("Prometheus");
      expect(prom.rows[0]?.[1]).toBe("1");

      await saveSource({
        name: "shop-db",
        kind: "postgres",
        endpoint: "127.0.0.1",
        secret: "gildline",
        databaseName: "gildline_source",
        username: "gildline",
      });
      const pg = await querySource("shop-db", "select 7 as answer");
      expect(pg.rows[0]?.[0]).toBe("7");

      await saveSource({
        name: "cloud-metrics",
        kind: "cloud",
        endpoint: "",
        secret: "",
        databaseName: "",
        username: "",
      });
      const cloud = await querySource("cloud-metrics", "cpu");
      expect(cloud.status).toContain("Not connected");
    } finally {
      server.close();
    }
  });

  it("records alert delivery without sending, stores a trace, and compares metric windows", async () => {
    await saveChannel({
      kind: "slack",
      label: "Shop room",
      destination: "https://hooks.slack.com/services/T000/B000/TEST",
      secret: "token",
    });
    await deliverFiring("firing-1", "Ledger error rate is high");
    const deliveries = await listDeliveries();
    expect(deliveries[0]?.status).toBe("recorded");
    expect(deliveries[0]?.detail).toContain("Nothing was sent");

    await recordTrace({
      traceId: "pay-1",
      spans: [
        { spanId: "1", service: "web", name: "pay", startedAt: new Date().toISOString(), durationMs: 20 },
        { spanId: "2", parentSpanId: "1", service: "pay", name: "charge", startedAt: new Date().toISOString(), durationMs: 8 },
      ],
    });
    expect((await getTrace("pay-1"))?.spans).toHaveLength(2);

    const compared = await runExplore("compare metrics latency_ms 1d vs 7d");
    expect(compared.rows).toHaveLength(2);
  });

  it("hides a restricted dashboard from another member until access is granted", async () => {
    await createFolder("Operations");
    const board = await saveBoard({
      folderId: null,
      name: "Private latency",
      visibility: "restricted",
      definition: { format: "gildline.dashboard.v1", panels: [{ title: "Latency", query: "metrics latency_ms last 7d" }] },
    });
    await importExample("dashboard", "service-health.json");
    await importExample("plugin", "error-watch.json");
    const ownerEmail = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    const other = await signUp({ email: `member-${crypto.randomUUID()}@example.com`, name: "Member", password: "password1" });
    const owner = await sql<{ id: string; workspace: string }>(
      "select u.id, m.workspace_id as workspace from users u join workspace_members m on m.user_id = u.id where u.email = $1",
      [ownerEmail],
    );
    await sql(
      "insert into workspace_members (workspace_id, user_id, role, created_at) values ($1,$2,'member',$3)",
      [owner[0].workspace, other.userId, new Date().toISOString()],
    );
    setFallbackActor({ ...other, workspaceId: owner[0].workspace, role: "member" });
    expect(await getBoard(board.id)).toBeNull();
    setFallbackActor({
      userId: owner[0].id,
      email: ownerEmail,
      name: "Test Owner",
      workspaceId: owner[0].workspace,
      workspaceSlug: "owner",
      workspaceName: "Owner",
      role: "owner",
    });
    await grantBoard(board.id, other.userId, "view");
    setFallbackActor({ ...other, workspaceId: owner[0].workspace, role: "member" });
    expect((await getBoard(board.id))?.canEdit).toBe(false);
  });
});
