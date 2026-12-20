import { currentWorkspaceId } from "./actor";
import { iso, sql } from "./db";
import { routeId } from "./route-id";
import { getRepositoryById, listCommits } from "./repos";
import { getRun, listRuns } from "./store";

export type TimelineKind = "commit" | "review" | "build" | "deployment" | "alert";

export type TimelineEntry = {
  kind: TimelineKind;
  at: string | null;
  title: string;
  detail: string;
  href: string | null;
  missing: boolean;
};

export type Timeline = {
  commit: string;
  projectKey: string | null;
  entries: TimelineEntry[];
};

function shortCommit(value: string): string {
  return /^[0-9a-f]{12,}$/i.test(value) ? value.slice(0, 7) : value;
}

function sameCommit(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

export async function listTimelineStarts(): Promise<Array<{ id: string; label: string; at: string; projectKey: string }>> {
  const runs = await listRuns();
  return runs
    .filter((run) => run.commitLabel)
    .slice(0, 20)
    .map((run) => ({
      id: run.id,
      label: `${run.projectKey} · ${shortCommit(run.commitLabel)} · ${run.name}`,
      at: run.startedAt,
      projectKey: run.projectKey,
    }));
}

export async function buildTimeline(anchor: string): Promise<Timeline | null> {
  const workspaceId = await currentWorkspaceId();
  const run = await getRun(routeId(anchor));
  const commit = run?.commitLabel?.trim() || routeId(anchor).trim();
  if (!commit) return null;

  const runs = (await listRuns()).filter((item) => sameCommit(item.commitLabel, commit));
  const projectId = run?.projectId ?? runs[0]?.projectId ?? null;
  const projectKey = run?.projectKey ?? runs[0]?.projectKey ?? null;
  const repositoryId = run?.repositoryId ?? runs.find((item) => item.repositoryId)?.repositoryId ?? null;

  const reviewRows = await sql<Record<string, unknown>>(
    `select r.id, r.title, r.source_ref, r.status, r.updated_at, p.key as project_key
     from reviews r
     join projects p on p.id = r.project_id
     where r.workspace_id = $1
     order by r.updated_at`,
    [workspaceId],
  );
  const reviews = reviewRows.filter((row) => {
    const source = String(row.source_ref ?? "");
    if (sameCommit(source, commit)) return true;
    return runs.some((item) => item.projectId && String(row.project_key) === item.projectKey && source === item.ref);
  });

  const deploymentRows = await sql<Record<string, unknown>>(
    `select d.*, p.key as project_key
     from deployments d
     join projects p on p.id = d.project_id
     where d.workspace_id = $1
     order by d.deployed_at`,
    [workspaceId],
  );
  const runIds = new Set(runs.map((item) => item.id));
  const deployments = deploymentRows.filter((row) => {
    const sha = String(row.commit_sha ?? "");
    const runId = row.run_id ? String(row.run_id) : "";
    return (sha && sameCommit(sha, commit)) || (runId && runIds.has(runId));
  });

  const startedAt = [
    ...runs.map((item) => item.startedAt),
    ...reviews.map((row) => iso(row.updated_at)),
    ...deployments.map((row) => iso(row.deployed_at)),
  ].sort()[0];

  const firingRows = projectId
    ? await sql<Record<string, unknown>>(
        `select f.id, f.message, f.fired_at, f.status, r.name as rule_name, r.project_id
         from alert_firings f
         join alert_rules r on r.id = f.rule_id
         where f.workspace_id = $1 and r.project_id = $2
         order by f.fired_at`,
        [workspaceId, projectId],
      )
    : [];
  const alerts = startedAt
    ? firingRows.filter((row) => new Date(iso(row.fired_at)).getTime() >= new Date(startedAt).getTime())
    : [];

  let commitHref: string | null = null;
  let commitDetail = "This commit label is stored on the workshop records.";
  if (repositoryId) {
    const repo = await getRepositoryById(repositoryId);
    if (repo) {
      const commits = await listCommits(repo, "HEAD", 80);
      const found = commits.find((item) => sameCommit(item.hash, commit) || sameCommit(item.shortHash, commit));
      commitHref = `/repos/${repo.name}`;
      commitDetail = found
        ? `${found.subject} · ${found.shortHash}`
        : `The repository ${repo.name} is linked, and this commit was not found in its recent history.`;
    }
  } else if (!run && runs.length === 0) {
    return null;
  }

  const entries: TimelineEntry[] = [];
  entries.push({
    kind: "commit",
    at: runs[0]?.startedAt ?? null,
    title: commit,
    detail: commitDetail,
    href: commitHref,
    missing: false,
  });

  if (reviews.length === 0) {
    entries.push({
      kind: "review",
      at: null,
      title: "No review stored",
      detail: "No review in this workshop points at this commit or its branch.",
      href: null,
      missing: true,
    });
  } else {
    for (const review of reviews) {
      entries.push({
        kind: "review",
        at: iso(review.updated_at),
        title: String(review.title),
        detail: `${String(review.project_key)} · ${String(review.status)} · ${String(review.source_ref)}`,
        href: `/reviews/${String(review.id)}`,
        missing: false,
      });
    }
  }

  if (runs.length === 0) {
    entries.push({
      kind: "build",
      at: null,
      title: "No build stored",
      detail: "No build in this workshop recorded this commit.",
      href: null,
      missing: true,
    });
  } else {
    for (const item of runs) {
      entries.push({
        kind: "build",
        at: item.startedAt,
        title: item.name,
        detail: `${item.projectKey} · ${item.status} · ${item.ref || "no branch"}`,
        href: `/runs/${item.id}`,
        missing: false,
      });
    }
  }

  if (deployments.length === 0) {
    entries.push({
      kind: "deployment",
      at: null,
      title: "No deployment stored",
      detail: "No deployment is linked to this commit or its builds.",
      href: null,
      missing: true,
    });
  } else {
    for (const deployment of deployments) {
      entries.push({
        kind: "deployment",
        at: iso(deployment.deployed_at),
        title: `${String(deployment.project_key)} · ${String(deployment.environment)}`,
        detail: `${String(deployment.status)}${deployment.commit_sha ? ` · ${String(deployment.commit_sha)}` : ""}`,
        href: "/releases",
        missing: false,
      });
    }
  }

  if (alerts.length === 0) {
    entries.push({
      kind: "alert",
      at: null,
      title: "No later alert stored",
      detail: projectId
        ? "No alert for this project was recorded after this change."
        : "This change is not tied to a project, so no alert could be matched.",
      href: null,
      missing: true,
    });
  } else {
    for (const alert of alerts) {
      entries.push({
        kind: "alert",
        at: iso(alert.fired_at),
        title: String(alert.rule_name),
        detail: `${String(alert.status)} · ${String(alert.message)}`,
        href: "/alerts",
        missing: false,
      });
    }
  }

  return { commit, projectKey, entries };
}
