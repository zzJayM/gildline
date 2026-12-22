import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { actorForUser, addMember, signIn, signUp } from "../src/lib/accounts";
import { currentActor, setFallbackActor } from "../src/lib/actor";
import { closeDb, sql } from "../src/lib/db";
import { importGithubRepository, parseGithubRepository, type GithubReader } from "../src/lib/github-import";
import { checkReleaseHealth } from "../src/lib/release-health";
import { runGit } from "../src/lib/repos";
import { readPublicStatusPage, saveStatusPage } from "../src/lib/status-pages";
import {
  createMetric,
  getProjectByKey,
  listIssues,
  listReviews,
  listServices,
  resetReadyForTests,
} from "../src/lib/store";
import { buildTimeline } from "../src/lib/timeline";

afterEach(async () => {
  await closeDb();
  resetReadyForTests();
});

function reader(): GithubReader {
  return {
    async getRepo(owner, name) {
      return {
        owner,
        name,
        description: "A copied checkout service",
        defaultBranch: "main",
        private: false,
        htmlUrl: `https://github.com/${owner}/${name}`,
      };
    },
    async listIssues() {
      return [{ number: 4, title: "Hold drops too soon", body: "The table hold ends early.", state: "open" }];
    },
    async listPulls() {
      return [
        {
          number: 8,
          title: "Keep the hold through payment",
          body: "Waits for the payment check.",
          state: "open",
          merged: false,
          sourceRef: "hold-through-payment",
          targetRef: "main",
        },
      ];
    },
    async clone(_owner, _name, destination) {
      await mkdir(destination, { recursive: true });
      await runGit(["init", "--bare", destination]);
    },
  };
}

describe("GitHub import", () => {
  it("reads a public repository address and rejects other hosts", () => {
    expect(parseGithubRepository("https://github.com/harbor/checkout.git")).toEqual({
      owner: "harbor",
      name: "checkout",
      sourceUrl: "https://github.com/harbor/checkout",
    });
    expect(() => parseGithubRepository("https://gitlab.example/harbor/checkout")).toThrow(/GitHub repository/);
  });

  it("stores imported issues and reviews in the signed-in workshop only", async () => {
    const imported = await importGithubRepository("harbor/checkout", reader());
    expect(imported.issueCount).toBe(1);
    expect(imported.reviewCount).toBe(1);
    const project = await getProjectByKey(imported.projectKey);
    expect(project).toBeTruthy();
    const issues = await listIssues(project!.id);
    expect(issues.some((issue) => issue.title === "Hold drops too soon")).toBe(true);
    const reviews = await listReviews({ projectId: project!.id });
    expect(reviews.some((review) => review.title === "Keep the hold through payment")).toBe(true);

    const ownerEmail = (await sql<{ email: string }>("select email from users where name = 'Test Owner'"))[0].email;
    const other = await signUp({
      email: `other-${crypto.randomUUID()}@example.com`,
      name: "Other Owner",
      password: "password1",
    });
    setFallbackActor(other);
    const hidden = await listIssues();
    expect(hidden.some((issue) => issue.title === "Hold drops too soon")).toBe(false);
    const hiddenReviews = await listReviews();
    expect(hiddenReviews.some((review) => review.title === "Keep the hold through payment")).toBe(false);

    setFallbackActor(await signIn(ownerEmail, "password1"));
    const visible = await listIssues(project!.id);
    expect(visible.some((issue) => issue.title === "Hold drops too soon")).toBe(true);
  });

  it("refuses a private repository and does not copy it", async () => {
    let cloned = false;
    const privateReader: GithubReader = {
      ...reader(),
      async getRepo(owner, name) {
        return { ...(await reader().getRepo(owner, name)), private: true, description: "A private checkout" };
      },
      async clone() {
        cloned = true;
      },
    };
    await expect(importGithubRepository("harbor/secret", privateReader)).rejects.toThrow(
      /Private repositories cannot be imported/,
    );
    expect(cloned).toBe(false);
    const stored = await sql<{ id: string }>("select id from repositories where name = 'secret'");
    expect(stored).toHaveLength(0);
  });

  it("refuses a repository that is not public", async () => {
    let cloned = false;
    const internalReader: GithubReader = {
      ...reader(),
      async getRepo(owner, name) {
        return { ...(await reader().getRepo(owner, name)), private: false, visibility: "internal" };
      },
      async clone() {
        cloned = true;
      },
    };
    await expect(importGithubRepository("harbor/internal", internalReader)).rejects.toThrow(
      /Private repositories cannot be imported/,
    );
    expect(cloned).toBe(false);
  });

  it("reads public GitHub repositories without a server token", async () => {
    const source = await readFile(path.join(process.cwd(), "src/lib/github-import.ts"), "utf8");
    expect(source).not.toContain("GILDLINE_GITHUB_TOKEN");
    expect(source).not.toContain("Authorization");
    expect(source).toContain("Private repositories cannot be imported");
  });

  it("reports a repository that cannot be read", async () => {
    const failing: GithubReader = {
      ...reader(),
      async getRepo() {
        throw new Error("unused");
      },
    };
    failing.getRepo = async () => {
      const { InputError } = await import("../src/lib/validate");
      throw new InputError("That repository could not be read. It may be private, missing, or mistyped.");
    };
    await expect(importGithubRepository("harbor/missing", failing)).rejects.toThrow(/could not be read/);
  });
});

describe("timeline, release health, and status pages", () => {
  it("links a stored commit to its review, build, and deployment", async () => {
    const runs = await sql<{ id: string; commit_label: string }>(
      "select id, commit_label from pipeline_runs where id like '%run-proj-harbor-0'",
    );
    expect(runs[0]?.commit_label).toBeTruthy();
    const timeline = await buildTimeline(runs[0].id);
    expect(timeline).toBeTruthy();
    expect(timeline!.entries.some((entry) => entry.kind === "review" && !entry.missing && entry.href?.startsWith("/reviews/"))).toBe(
      true,
    );
    expect(timeline!.entries.some((entry) => entry.kind === "build" && entry.href?.startsWith("/runs/"))).toBe(true);
    expect(timeline!.entries.some((entry) => entry.kind === "deployment" && !entry.missing)).toBe(true);
  });

  it("says when a commit has no stored review", async () => {
    const timeline = await buildTimeline("no-such-commit");
    expect(timeline).toBeNull();
    const lone = await sql<{ id: string }>("select id from pipeline_runs where commit_label = 'c51e' limit 1");
    const missing = await buildTimeline(lone[0].id);
    expect(missing?.entries.some((entry) => entry.kind === "review" && entry.missing)).toBe(true);
    expect(missing?.entries.find((entry) => entry.kind === "review")?.detail).toMatch(/No review/);
  });

  it("flags a release that made errors worse and stays quiet without data", async () => {
    const project = await getProjectByKey("HARBOR");
    const services = await listServices(project!.id);
    const deploymentId = crypto.randomUUID();
    const deployedAt = new Date(Date.now() - 60 * 60 * 1000);
    await sql(
      `insert into deployments (id, project_id, environment, status, deployed_at, workspace_id, commit_sha)
       values ($1,$2,'live','passed',$3,$4,'health-check')`,
      [deploymentId, project!.id, deployedAt.toISOString(), project!.id.split(":")[0]],
    );
    const workspaceId = (await sql<{ workspace_id: string }>("select workspace_id from projects where id = $1", [project!.id]))[0]
      .workspace_id;
    await sql("update deployments set workspace_id = $2 where id = $1", [deploymentId, workspaceId]);

    const emptyId = crypto.randomUUID();
    await sql(
      `insert into deployments (id, project_id, environment, status, deployed_at, workspace_id)
       values ($1,$2,'test','passed',$3,$4)`,
      [emptyId, project!.id, new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(), workspaceId],
    );
    const incomplete = await checkReleaseHealth(emptyId);
    expect(incomplete.status).toBe("incomplete");
    expect(incomplete.summary).toMatch(/could not be completed/);

    for (const hours of [6, 3]) {
      await createMetric({
        projectId: project!.id,
        serviceId: services[0].id,
        name: "error_rate",
        value: 0.01,
        recordedAt: new Date(deployedAt.getTime() - hours * 60 * 60 * 1000).toISOString(),
      });
      await createMetric({
        projectId: project!.id,
        serviceId: services[0].id,
        name: "latency_ms",
        value: 120,
        recordedAt: new Date(deployedAt.getTime() - hours * 60 * 60 * 1000).toISOString(),
      });
    }
    for (const minutes of [10, 20]) {
      await createMetric({
        projectId: project!.id,
        serviceId: services[0].id,
        name: "error_rate",
        value: 0.08,
        recordedAt: new Date(deployedAt.getTime() + minutes * 60 * 1000).toISOString(),
      });
      await createMetric({
        projectId: project!.id,
        serviceId: services[0].id,
        name: "latency_ms",
        value: 180,
        recordedAt: new Date(deployedAt.getTime() + minutes * 60 * 1000).toISOString(),
      });
    }
    const worse = await checkReleaseHealth(deploymentId);
    expect(worse.status).toBe("worse");
    expect(worse.afterErrorRate ?? 0).toBeGreaterThan(worse.beforeErrorRate ?? 0);
  });

  it("keeps an unpublished status page private and publishes only chosen service names", async () => {
    const project = await getProjectByKey("HARBOR");
    const services = await listServices(project!.id);
    const chosen = services[0];
    const page = await saveStatusPage({
      projectId: project!.id,
      title: "Harbor status",
      slug: "harbor",
      published: false,
      serviceIds: [chosen.id],
    });
    const workspace = await sql<{ slug: string }>("select slug from workspaces where id = $1", [
      (await sql<{ workspace_id: string }>("select workspace_id from projects where id = $1", [project!.id]))[0].workspace_id,
    ]);
    expect(await readPublicStatusPage(workspace[0].slug, "harbor")).toBeNull();

    await saveStatusPage({
      projectId: project!.id,
      title: "Harbor status",
      slug: "harbor",
      published: true,
      serviceIds: [chosen.id],
    });
    const published = await readPublicStatusPage(workspace[0].slug, "harbor");
    expect(published?.services.map((service) => service.name)).toEqual([chosen.name]);
    expect(JSON.stringify(published)).not.toContain("http");
    expect(published?.services[0]).not.toHaveProperty("url");
    expect(page.published).toBe(false);

    const owner = await currentActor();
    const memberEmail = `member-${crypto.randomUUID()}@example.com`;
    const member = await signUp({
      email: memberEmail,
      name: "Workshop Member",
      password: "password1",
    });
    setFallbackActor(owner);
    await addMember(owner, memberEmail, "member");
    setFallbackActor(await actorForUser(member.userId, owner.workspaceId));
    await expect(
      saveStatusPage({
        projectId: project!.id,
        title: "Harbor status",
        slug: "harbor",
        published: true,
        serviceIds: [chosen.id],
      }),
    ).rejects.toThrow(/owner/);
    setFallbackActor(owner);

    const other = await signUp({
      email: `viewer-${crypto.randomUUID()}@example.com`,
      name: "Other Owner",
      password: "password1",
    });
    expect(await readPublicStatusPage(other.workspaceSlug, "harbor")).toBeNull();
  });
});
