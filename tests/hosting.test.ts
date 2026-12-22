import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { actorForGit, signIn, signUp } from "../src/lib/accounts";
import { setFallbackActor } from "../src/lib/actor";
import { enqueueBuild, getBuildDefinition, saveBuildDefinition, waitForBuild } from "../src/lib/builds";
import { closeDb, sql } from "../src/lib/db";
import { createMonitor, recordAgentReport } from "../src/lib/monitor";
import { recordTrace } from "../src/lib/traces";
import { hashSecret, verifySecret } from "../src/lib/password";
import { createRepository, getRepository, listCommits, repoDiskPath, runGit } from "../src/lib/repos";
import { getProjectByKey, getRun, listProjects, resetReadyForTests } from "../src/lib/store";

afterEach(async () => {
  await closeDb();
  resetReadyForTests();
});

describe("accounts and isolation", () => {
  it("stores a password hash rather than the password", async () => {
    const hash = await hashSecret("correct horse");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash.includes("correct horse")).toBe(false);
    expect(await verifySecret("correct horse", hash)).toBe(true);
    const email = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    const actor = await signIn(email, "password1");
    const stored = await sql<{ password_hash: string }>("select password_hash from users where id = $1", [actor.userId]);
    expect(stored[0]?.password_hash.includes("password1")).toBe(false);
  });

  it("keeps one workshop hidden from another account", async () => {
    const first = await listProjects();
    expect(first.some((project) => project.key === "HARBOR")).toBe(true);
    const ownerEmail = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    const other = await signUp({
      email: "other@example.com",
      name: "Other Owner",
      password: "password1",
    });
    setFallbackActor(other);
    await createRepository({ name: "secret", summary: "Private", projectId: null });
    expect(await getRepository("secret")).toBeTruthy();
    setFallbackActor(await signIn(ownerEmail, "password1"));
    expect(await getRepository("secret")).toBeNull();
    const visible = await listProjects();
    expect(visible.every((project) => project.id.startsWith(other.workspaceId) === false)).toBe(true);
  });
});

describe("git repositories and builds", () => {
  it("creates a repository, accepts a commit, and runs a real build", async () => {
    const project = await getProjectByKey("HARBOR");
    expect(project).toBeTruthy();
    const repo = await createRepository({
      name: "harbor",
      summary: "Checkout service",
      projectId: project!.id,
    });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-src-"));
    const secret = path.join(tmpdir(), `gildline-secret-${crypto.randomUUID()}`);
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "README.md"), "Harbor checkout\n");
      await runGit(["add", "README.md"], work);
      await runGit(["commit", "-m", "Add the harbor readme"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);
      const commits = await listCommits(repo, "main");
      expect(commits[0]?.subject).toBe("Add the harbor readme");

      await writeFile(secret, "host-secret-marker\n");
      await saveBuildDefinition({
        repositoryId: repo.id,
        steps: [
          "echo gildline-build-ok",
          "cat README.md",
          "ls /home >/dev/null 2>&1 && echo leaked-home || echo home-hidden",
          `cat ${secret} >/dev/null 2>&1 && echo leaked-secret || echo secret-hidden`,
          "mkdir -p /tmp/x && chroot /tmp/x /bin/sh -c 'echo ESCAPED' && echo chroot-ok || echo chroot-blocked",
          "mkdir -p /tmp/m && mount -t tmpfs none /tmp/m && echo mounted || echo mount-blocked",
        ].join("\n"),
        timeoutSeconds: 20,
        allowNetwork: false,
      });
      const runId = await enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" });
      await waitForBuild(runId, 25000);
      const run = await getRun(runId);
      expect(run?.executed).toBe(true);
      expect(run?.status).toBe("passed");
      expect(run?.logText).toContain("gildline-build-ok");
      expect(run?.logText).toContain("Harbor checkout");
      expect(run?.logText).toContain("home-hidden");
      expect(run?.logText).toContain("secret-hidden");
      expect(run?.logText).toContain("chroot-blocked");
      expect(run?.logText).toContain("mount-blocked");
      expect(run?.logText).not.toContain("host-secret-marker");
      expect(run?.logText).not.toContain("ESCAPED");
      expect(run?.durationMs).toBeGreaterThan(0);
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(secret, { force: true });
    }
  });

  it("refuses to run a build without isolation tools", async () => {
    const script = await readFile(path.join(process.cwd(), "scripts", "sandbox-build.sh"), "utf8");
    expect(script).toContain("unshare");
    expect(script).toContain("pivot_root");
    expect(script).toContain("--net");
    expect(script).toContain("setpriv");
    expect(script).toContain("--no-new-privs");
    expect(script).not.toContain("NET_ARGS");
    expect(script).toContain("exit 78");
  });

  it("refuses another build after a workshop reaches its start limit", async () => {
    const project = await getProjectByKey("HARBOR");
    const repo = await createRepository({
      name: "build-limit",
      summary: "Build limit",
      projectId: project!.id,
    });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-limit-"));
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "README.md"), "Limit\n");
      await runGit(["add", "README.md"], work);
      await runGit(["commit", "-m", "Add a readme"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main"], work);
      await saveBuildDefinition({
        repositoryId: repo.id,
        steps: "true",
        timeoutSeconds: 20,
        allowNetwork: false,
      });
      const startedAt = new Date().toISOString();
      for (let index = 0; index < 10; index += 1) {
        await sql(
          `insert into pipeline_runs
            (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id, log_text, repository_id, executed)
           values ($1,$2,$3,'passed',$4,1,'main','abc123','test',$5,'',$6,true)`,
          [`limit-${index}-${repo.id}`, project!.id, "build build-limit", startedAt, repo.workspaceId, repo.id],
        );
      }
      await expect(enqueueBuild({ repository: repo, ref: "main", triggeredBy: "test" })).rejects.toThrow(
        /too many builds/,
      );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("keeps a requested build network closed", async () => {
    const project = await getProjectByKey("LEDGER");
    const repo = await createRepository({
      name: "closed-net",
      summary: "Network stays closed",
      projectId: project!.id,
    });
    const saved = await saveBuildDefinition({
      repositoryId: repo.id,
      steps: "true",
      timeoutSeconds: 20,
      allowNetwork: true,
    });
    expect(saved.allowNetwork).toBe(false);
    const stored = await getBuildDefinition(repo.id);
    expect(stored?.allowNetwork).toBe(false);
  });
});

describe("live monitoring", () => {
  it("accepts an agent report and marks the service fresh", async () => {
    const project = await getProjectByKey("LEDGER");
    const created = await createMonitor({
      projectId: project!.id,
      name: "ledger-host",
      kind: "agent",
      url: "",
    });
    expect(created.token).toBeTruthy();
    await recordAgentReport(created.token!, {
      cpu: 12,
      memory: 44,
      disk: 51,
      logs: [{ level: "info", message: "ledger agent heartbeat" }],
    });
    const rows = await sql<{ last_status: string; last_cpu: number }>(
      "select last_status, last_cpu from monitors where id = $1",
      [created.monitor.id],
    );
    expect(rows[0]?.last_status).toBe("healthy");
    expect(Number(rows[0]?.last_cpu)).toBe(12);
  });

  it("rejects an oversized agent log batch, a bad log entry, and a flood of reports", async () => {
    const project = await getProjectByKey("LEDGER");
    const created = await createMonitor({
      projectId: project!.id,
      name: "ledger-limit",
      kind: "agent",
      url: "",
    });
    const token = created.token!;
    await expect(
      recordAgentReport(token, {
        cpu: 1,
        memory: 1,
        disk: 1,
        logs: Array.from({ length: 101 }, (_, index) => ({ level: "info", message: `line ${index}` })),
      }),
    ).rejects.toThrow(/at most 100 log entries/);
    await expect(
      recordAgentReport(token, {
        cpu: 1,
        memory: 1,
        disk: 1,
        logs: [{ level: "fatal", message: "nope" }],
      }),
    ).rejects.toThrow(/Log level/);
    await expect(
      recordAgentReport(token, {
        cpu: 1,
        memory: 1,
        disk: 1,
        logs: [{ level: "error", message: "x".repeat(1001) }],
      }),
    ).rejects.toThrow(/too long/);
    const now = new Date().toISOString();
    for (let index = 0; index < 60; index += 1) {
      await sql("insert into auth_rate_events (id, kind, rate_key, created_at) values ($1,$2,$3,$4)", [
        `agent-${created.monitor.id}-${index}`,
        "agent-report",
        created.monitor.id,
        now,
      ]);
    }
    await expect(recordAgentReport(token, { cpu: 1, memory: 1, disk: 1, logs: [] })).rejects.toThrow(/too many reports/);
  });

  it("rejects too many trace spans and an invalid span start time", async () => {
    const startedAt = new Date().toISOString();
    await expect(
      recordTrace({
        traceId: "too-many",
        spans: Array.from({ length: 201 }, (_, index) => ({
          spanId: String(index),
          service: "web",
          name: "step",
          startedAt,
          durationMs: 1,
        })),
      }),
    ).rejects.toThrow(/at most 200 spans/);
    await expect(
      recordTrace({
        traceId: "bad-start",
        spans: [{ spanId: "1", service: "web", name: "step", startedAt: "not-a-date", durationMs: 4 }],
      }),
    ).rejects.toThrow(/start time/);
    await expect(
      recordTrace({
        traceId: "bad-duration",
        spans: [{ spanId: "1", service: "web", name: "step", startedAt, durationMs: -1 }],
      }),
    ).rejects.toThrow(/duration/);
  });
});

describe("git credentials", () => {
  it("accepts an account password for Git access", async () => {
    const email = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    const actor = await actorForGit(email, "password1");
    expect(actor?.email).toBe(email);
    expect(await actorForGit(email, "wrong-password")).toBeNull();
  });
});
