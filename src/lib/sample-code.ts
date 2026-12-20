import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runWithActor, type Actor } from "./actor";
import { saveBranchRule } from "./protect";
import { createRepository, repoDiskPath, runGit } from "./repos";
import { recordTrace } from "./traces";
import { sql } from "./db";

async function ensureSampleApproval(actor: Actor): Promise<void> {
  const reviewId = `${actor.workspaceId}:review-h2`;
  const review = await sql<{ id: string; status: string }>(
    "select id, status from reviews where workspace_id = $1 and id = $2",
    [actor.workspaceId, reviewId],
  );
  if (!review[0] || review[0].status !== "approved") return;
  await sql(
    `insert into review_approvals (review_id, user_id, user_name, workspace_id, created_at)
     values ($1,$2,$3,$4,$5)
     on conflict (review_id, user_id) do nothing`,
    [reviewId, actor.userId, actor.name, actor.workspaceId, new Date().toISOString()],
  );
}

export async function seedSampleCode(actor: Actor): Promise<void> {
  await runWithActor(actor, async () => {
    const projects = await sql<{ id: string }>("select id from projects where workspace_id = $1 and key = 'HARBOR'", [
      actor.workspaceId,
    ]);
    if (!projects[0]) return;
    const existing = await sql<{ id: string }>("select id from repositories where workspace_id = $1 and name = 'harbor-sample'", [
      actor.workspaceId,
    ]);
    if (existing[0]) {
      await ensureSampleApproval(actor);
      return;
    }
    await rm(repoDiskPath(actor.workspaceId, "harbor-sample"), { recursive: true, force: true });
    const repo = await createRepository({
      name: "harbor-sample",
      summary: "Sample checkout service",
      projectId: projects[0].id,
    });
    const work = await mkdtemp(path.join(tmpdir(), "gildline-sample-"));
    try {
      await runGit(["init", "-b", "main"], work);
      await runGit(["config", "user.email", "ada@example.com"], work);
      await runGit(["config", "user.name", "Ada Voss"], work);
      await writeFile(path.join(work, "checkout.js"), "export function receipt() {\n  return \"Receipt ready\";\n}\n");
      await writeFile(path.join(work, "index.html"), "<!doctype html><title>Harbor</title><h1>Harbor checkout</h1>\n");
      await writeFile(
        path.join(work, "package.json"),
        JSON.stringify({ name: "harbor", version: "1.0.0", dependencies: { lodash: "4.17.21" } }, null, 2),
      );
      await runGit(["add", "."], work);
      await runGit(["commit", "-m", "Start the harbor checkout"], work);
      await runGit(["checkout", "-b", "receipt-empty-state"], work);
      await writeFile(
        path.join(work, "checkout.js"),
        "export function receipt(found) {\n  if (!found) return \"That booking link has expired.\";\n  return \"Receipt ready\";\n}\n",
      );
      await runGit(["add", "checkout.js"], work);
      await runGit(["commit", "-m", "Explain an expired receipt link"], work);
      await runGit(["checkout", "-b", "hold-through-payment", "main"], work);
      await writeFile(path.join(work, "hold.js"), "export const holdMinutes = 12;\n");
      await runGit(["add", "hold.js"], work);
      await runGit(["commit", "-m", "Keep a table hold through payment"], work);
      await runGit(["remote", "add", "gildline", repoDiskPath(repo.workspaceId, repo.name)], work);
      await runGit(["push", "gildline", "main", "receipt-empty-state", "hold-through-payment"], work);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    await sql("update reviews set repository_id = $2 where workspace_id = $1 and project_id = $3", [
      actor.workspaceId,
      repo.id,
      projects[0].id,
    ]);
    const mainCommit = (await runGit(["--git-dir", repoDiskPath(repo.workspaceId, repo.name), "rev-parse", "main"])).trim();
    await sql(
      "update pipeline_runs set commit_label = $2, repository_id = $3 where workspace_id = $1 and id = $4",
      [actor.workspaceId, mainCommit, repo.id, `${actor.workspaceId}:run-proj-harbor-0`],
    );
    await sql(
      "update reviews set source_ref = $2 where workspace_id = $1 and id = $3",
      [actor.workspaceId, mainCommit, `${actor.workspaceId}:review-harbor-release`],
    );
    await sql(
      "update deployments set commit_sha = $2, repository_id = $3 where workspace_id = $1 and id = $4",
      [actor.workspaceId, mainCommit, repo.id, `${actor.workspaceId}:dep-harbor-0`],
    );
    await saveBranchRule({ repositoryId: repo.id, branch: "main", protectPushes: true, requiredApprovals: 1 });
    await ensureSampleApproval(actor);
    const start = new Date(Date.now() - 60_000).toISOString();
    await recordTrace({
      traceId: "harbor-receipt",
      spans: [
        { spanId: "a", service: "checkout-web", name: "GET /receipt", startedAt: start, durationMs: 84 },
        {
          spanId: "b",
          parentSpanId: "a",
          service: "booking-api",
          name: "load booking",
          startedAt: new Date(Date.now() - 59_960).toISOString(),
          durationMs: 31,
        },
        {
          spanId: "c",
          parentSpanId: "a",
          service: "payment-bridge",
          name: "read receipt",
          startedAt: new Date(Date.now() - 59_920).toISOString(),
          durationMs: 22,
        },
      ],
    });
  });
}
