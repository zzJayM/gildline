import { currentWorkspaceId } from "./actor";
import { evaluateRule } from "./alerts";
import {
  FREE_LIMITS,
  billingStatusFromStart,
  freeLogCutoff,
  type BillingStatus,
} from "./billing";
import { bool, closeDb, execSql, iso, newId, num, sql } from "./db";
import { joinLabels, splitLabels } from "./format";
import type { ImportPayload } from "./import";
import { median, runSuccessStamps, seriesFromBuckets, successRate } from "./metrics";
import { assertGitRef } from "./git-ref";
import { routeId } from "./route-id";
import { clearWorkshop, seedSampleWorkshop } from "./seed";
import { rangeStart } from "./time";
import type {
  AlertFiring,
  AlertRule,
  BenchSnapshot,
  DashboardSnapshot,
  Deployment,
  EventRecord,
  ImportResult,
  Issue,
  IssueNote,
  MetricPoint,
  Person,
  PipelineRun,
  Project,
  Review,
  ServiceHealth,
  TimeRange,
} from "./types";
import { InputError } from "./validate";

const readyState = globalThis as unknown as { gildlineReady?: Promise<void> };

export async function ready(): Promise<void> {
  readyState.gildlineReady ??= prepare().catch((error: unknown) => {
    readyState.gildlineReady = undefined;
    throw error;
  });
  await readyState.gildlineReady;
}

export function resetReadyForTests(): void {
  readyState.gildlineReady = undefined;
}

async function prepare(): Promise<void> {
  await sql("select 1");
}

async function ensureBillingState(workspaceId: string): Promise<void> {
  const rows = await sql<{ id: string }>("select id from billing_state where workspace_id = $1 or id = $1", [workspaceId]);
  if (rows[0]) return;
  const now = new Date().toISOString();
  await sql(
    "insert into billing_state (id, trial_started_at, plan, updated_at, workspace_id) values ($1, $2, $3, $4, $5)",
    [workspaceId, now, "trial", now, workspaceId],
  );
}

export async function billingStatus(): Promise<BillingStatus> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  await ensureBillingState(workspaceId);
  const rows = await sql<{
    trial_started_at: string | Date;
    plan: string;
    paypal_subscription_id: string | null;
    paypal_plan_key: string | null;
    paypal_status: string | null;
    paypal_checked_at: string | Date | null;
  }>(
    "select trial_started_at, plan, paypal_subscription_id, paypal_plan_key, paypal_status, paypal_checked_at from billing_state where workspace_id = $1 or id = $1",
    [workspaceId],
  );
  const started = rows[0] ? iso(rows[0].trial_started_at) : new Date().toISOString();
  const paid = await refreshPaidAccess(workspaceId, rows[0]);
  return billingStatusFromStart(started, new Date(), paid);
}

async function refreshPaidAccess(
  workspaceId: string,
  row:
    | {
        plan: string;
        paypal_subscription_id: string | null;
        paypal_plan_key: string | null;
        paypal_status: string | null;
        paypal_checked_at: string | Date | null;
      }
    | undefined,
): Promise<boolean> {
  if (!row?.paypal_subscription_id || !row.paypal_plan_key) return false;
  const { paypalCredentials, readVerifiedSubscription, resolvePaypalCheckout, subscriptionGrantsAccess } = await import("./paypal");
  if (!paypalCredentials()) return false;
  const checkedAt = row.paypal_checked_at ? new Date(iso(row.paypal_checked_at)).getTime() : 0;
  if (row.plan === "paid" && Date.now() - checkedAt < 15 * 60 * 1000) return true;
  try {
    const checkout = await resolvePaypalCheckout();
    const planKey = row.paypal_plan_key as "monthly" | "annual" | "biennial";
    if (!checkout.active || !checkout.plans[planKey]) return false;
    const subscription = await readVerifiedSubscription(row.paypal_subscription_id);
    const paid = subscriptionGrantsAccess(subscription, workspaceId, planKey, checkout.plans[planKey]);
    await sql(
      "update billing_state set paypal_status = $2, paypal_checked_at = $3, plan = $4, updated_at = $3 where workspace_id = $1 or id = $1",
      [workspaceId, subscription.status ?? "UNKNOWN", new Date().toISOString(), paid ? "paid" : "free"],
    );
    return paid;
  } catch {
    const checkedAt = row.paypal_checked_at ? new Date(iso(row.paypal_checked_at)).getTime() : 0;
    return row.plan === "paid" && Date.now() - checkedAt < 24 * 60 * 60 * 1000;
  }
}

export async function recordVerifiedSubscription(input: {
  workspaceId: string;
  subscriptionId: string;
  planKey: "monthly" | "annual" | "biennial";
  status: string;
  paid: boolean;
}): Promise<void> {
  await ready();
  await ensureBillingState(input.workspaceId);
  await sql(
    `update billing_state
     set paypal_subscription_id = $2, paypal_plan_key = $3, paypal_status = $4, paypal_checked_at = $5, plan = $6, updated_at = $5
     where workspace_id = $1 or id = $1`,
    [
      input.workspaceId,
      input.subscriptionId,
      input.planKey,
      input.status,
      new Date().toISOString(),
      input.paid ? "paid" : "free",
    ],
  );
}

export async function setTrialStartedAtForTests(startedAt: string): Promise<void> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  await ensureBillingState(workspaceId);
  await sql("update billing_state set trial_started_at = $2, updated_at = $3 where workspace_id = $1 or id = $1", [
    workspaceId,
    startedAt,
    new Date().toISOString(),
  ]);
}

export async function resetSampleWorkshop(): Promise<void> {
  await ready();
  const { currentActor } = await import("./actor");
  const actor = await currentActor();
  if (actor.role !== "owner") throw new InputError("Only a workshop owner can restore the sample workshop");
  const workspaceId = actor.workspaceId;
  await clearWorkshop(workspaceId);
  const { rm } = await import("node:fs/promises");
  const path = await import("node:path");
  const { dataRoot } = await import("./data-root");
  await rm(path.join(dataRoot(), "repos", workspaceId), { recursive: true, force: true });
  await seedSampleWorkshop(workspaceId);
  const { seedSampleCode } = await import("./sample-code");
  await seedSampleCode(actor);
  await ensureBillingState(workspaceId);
  await evaluateAlerts();
}

export async function listPeople(): Promise<Person[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  return sql<Person>("select id, name, role from people where workspace_id = $1 order by name", [workspaceId]);
}

export async function listProjects(): Promise<Project[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>("select * from projects where workspace_id = $1 order by name", [workspaceId]);
  return rows.map(mapProject);
}

export async function getProjectByKey(key: string): Promise<Project | null> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>("select * from projects where workspace_id = $1 and key = $2", [workspaceId, key.toUpperCase()]);
  return rows[0] ? mapProject(rows[0]) : null;
}

export async function createProject(input: {
  key: string;
  name: string;
  summary: string;
  accent?: string;
}): Promise<Project> {
  await ready();
  await assertProjectCapacity();
  const existing = await getProjectByKey(input.key);
  if (existing) throw new InputError("That project key is already in use");
  const project: Project = {
    id: newId(),
    key: input.key,
    name: input.name,
    summary: input.summary,
    accent: input.accent || "#8d6a32",
    createdAt: new Date().toISOString(),
  };
  const workspaceId = await currentWorkspaceId();
  await sql(
    "insert into projects (id, key, name, summary, accent, created_at, workspace_id) values ($1,$2,$3,$4,$5,$6,$7)",
    [project.id, project.key, project.name, project.summary, project.accent, project.createdAt, workspaceId],
  );
  await markCustomData();
  return project;
}

export async function listIssues(projectId?: string): Promise<Issue[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = projectId
    ? await sql<Record<string, unknown>>(issueSelect + " where i.workspace_id = $1 and i.project_id = $2 order by i.number", [workspaceId, projectId])
    : await sql<Record<string, unknown>>(issueSelect + " where i.workspace_id = $1 order by p.key, i.number", [workspaceId]);
  return rows.map(mapIssue);
}

export async function getIssue(projectKey: string, number: number): Promise<Issue | null> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(issueSelect + " where i.workspace_id = $1 and p.key = $2 and i.number = $3", [
    workspaceId,
    projectKey.toUpperCase(),
    number,
  ]);
  return rows[0] ? mapIssue(rows[0]) : null;
}

export async function getIssueById(id: string): Promise<Issue | null> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(issueSelect + " where i.workspace_id = $1 and i.id = $2", [workspaceId, id]);
  return rows[0] ? mapIssue(rows[0]) : null;
}

export async function createIssue(input: {
  projectId: string;
  title: string;
  body: string;
  status: Issue["status"];
  priority: Issue["priority"];
  assigneeId: string | null;
  labels: string[];
}): Promise<Issue> {
  await ready();
  const next = await sql<{ next: number }>(
    "select coalesce(max(number), 0) + 1 as next from issues where project_id = $1",
    [input.projectId],
  );
  const id = newId();
  const now = new Date().toISOString();
  await sql(
    `insert into issues
      (id, project_id, number, title, body, status, priority, assignee_id, labels, created_at, updated_at, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      id,
      input.projectId,
      num(next[0]?.next ?? 1),
      input.title,
      input.body,
      input.status,
      input.priority,
      input.assigneeId,
      joinLabels(input.labels),
      now,
      now,
      await currentWorkspaceId(),
    ],
  );
  await markCustomData();
  await evaluateAlerts();
  const issue = await getIssueById(id);
  if (!issue) throw new Error("Issue was not stored");
  return issue;
}

export async function updateIssue(
  id: string,
  patch: Partial<{
    title: string;
    body: string;
    status: Issue["status"];
    priority: Issue["priority"];
    assigneeId: string | null;
    labels: string[];
  }>,
): Promise<Issue> {
  await ready();
  const current = await getIssueById(id);
  if (!current) throw new InputError("Issue not found");
  const next = {
    title: patch.title ?? current.title,
    body: patch.body ?? current.body,
    status: patch.status ?? current.status,
    priority: patch.priority ?? current.priority,
    assigneeId: patch.assigneeId === undefined ? current.assigneeId : patch.assigneeId,
    labels: patch.labels ?? current.labels,
  };
  await sql(
    `update issues
     set title = $2, body = $3, status = $4, priority = $5, assignee_id = $6, labels = $7, updated_at = $8
     where id = $1`,
    [id, next.title, next.body, next.status, next.priority, next.assigneeId, joinLabels(next.labels), new Date().toISOString()],
  );
  await markCustomData();
  await evaluateAlerts();
  const issue = await getIssueById(id);
  if (!issue) throw new Error("Issue was not stored");
  return issue;
}

export async function listIssueNotes(issueId: string): Promise<IssueNote[]> {
  await ready();
  const rows = await sql<Record<string, unknown>>(
    `select n.*, coalesce(u.name, p.name) as author_name
     from issue_notes n
     left join users u on u.id = n.author_id
     left join people p on p.id = n.author_id
     where n.issue_id = $1 and n.workspace_id = $2
     order by n.created_at`,
    [issueId, await currentWorkspaceId()],
  );
  return rows.map((row) => ({
    id: String(row.id),
    issueId: String(row.issue_id),
    authorId: row.author_id ? String(row.author_id) : null,
    authorName: row.author_name ? String(row.author_name) : null,
    body: String(row.body),
    createdAt: iso(row.created_at),
  }));
}

export async function addIssueNote(issueId: string, body: string, authorId: string | null): Promise<IssueNote> {
  await ready();
  const issue = await getIssueById(issueId);
  if (!issue) throw new InputError("Issue not found");
  const note = {
    id: newId(),
    issueId,
    authorId,
    body,
    createdAt: new Date().toISOString(),
  };
  await sql(
    "insert into issue_notes (id, issue_id, author_id, body, created_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
    [note.id, note.issueId, note.authorId, note.body, note.createdAt, await currentWorkspaceId()],
  );
  await sql("update issues set updated_at = $2 where id = $1", [issueId, note.createdAt]);
  await markCustomData();
  const notes = await listIssueNotes(issueId);
  return notes[notes.length - 1];
}

export async function listReviews(filters?: { status?: string; projectId?: string }): Promise<Review[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rebuilt: string[] = ["r.workspace_id = $1"];
  const rebuiltParams: unknown[] = [workspaceId];
  if (filters?.status) {
    rebuiltParams.push(filters.status);
    rebuilt.push(`r.status = $${rebuiltParams.length}`);
  }
  if (filters?.projectId) {
    rebuiltParams.push(filters.projectId);
    rebuilt.push(`r.project_id = $${rebuiltParams.length}`);
  }
  const rows = await sql<Record<string, unknown>>(
    reviewSelect + ` where ${rebuilt.join(" and ")}` + " order by r.updated_at desc",
    rebuiltParams,
  );
  return rows.map(mapReview);
}

export async function getReview(id: string): Promise<Review | null> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(reviewSelect + " where r.workspace_id = $1 and r.id = $2", [
    workspaceId,
    routeId(id),
  ]);
  return rows[0] ? mapReview(rows[0]) : null;
}

export async function createReview(input: {
  projectId: string;
  title: string;
  summary: string;
  authorId: string | null;
  reviewerId: string | null;
  sourceRef: string;
  targetRef: string;
  issueId: string | null;
}): Promise<Review> {
  await ready();
  const sourceRef = assertGitRef(input.sourceRef, "Source");
  const targetRef = assertGitRef(input.targetRef, "Target");
  const next = await sql<{ next: number }>(
    "select coalesce(max(number), 0) + 1 as next from reviews where project_id = $1",
    [input.projectId],
  );
  const id = newId();
  const now = new Date().toISOString();
  const workspaceId = await currentWorkspaceId();
  const projectRows = await sql<{ repository_id: string | null }>(
    "select repository_id from projects where id = $1 and workspace_id = $2",
    [input.projectId, workspaceId],
  );
  await sql(
    `insert into reviews
      (id, project_id, number, title, summary, author_id, reviewer_id, source_ref, target_ref, status, issue_id, created_at, updated_at, workspace_id, repository_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10,$11,$12,$13,$14)`,
    [
      id,
      input.projectId,
      num(next[0]?.next ?? 1),
      input.title,
      input.summary,
      input.authorId,
      input.reviewerId,
      sourceRef,
      targetRef,
      input.issueId,
      now,
      now,
      workspaceId,
      projectRows[0]?.repository_id ?? null,
    ],
  );
  await markCustomData();
  const review = await getReview(id);
  if (!review) throw new Error("Review was not stored");
  return review;
}

export async function updateReviewStatus(id: string, status: Review["status"]): Promise<Review> {
  await ready();
  const current = await getReview(id);
  if (!current) throw new InputError("Review not found");
  await sql("update reviews set status = $2, updated_at = $3 where id = $1", [id, status, new Date().toISOString()]);
  await markCustomData();
  const review = await getReview(id);
  if (!review) throw new Error("Review was not stored");
  return review;
}

export async function updateReview(id: string, status: Review["status"]): Promise<Review> {
  if (status === "approved") {
    const { approveReview } = await import("./diffs");
    await approveReview(id);
    const review = await getReview(id);
    if (!review) throw new InputError("Review not found");
    return review;
  }
  if (status === "landed") {
    const { mergeReview } = await import("./diffs");
    await mergeReview(id);
    const review = await getReview(id);
    if (!review) throw new InputError("Review not found");
    return review;
  }
  return updateReviewStatus(id, status);
}

export async function listRuns(filters?: { projectId?: string; status?: string }): Promise<PipelineRun[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rebuilt = ["r.workspace_id = $1"];
  const rebuiltParams: unknown[] = [workspaceId];
  if (filters?.projectId) {
    rebuiltParams.push(filters.projectId);
    rebuilt.push(`r.project_id = $${rebuiltParams.length}`);
  }
  if (filters?.status) {
    rebuiltParams.push(filters.status);
    rebuilt.push(`r.status = $${rebuiltParams.length}`);
  }
  const rows = await sql<Record<string, unknown>>(runSelect + ` where ${rebuilt.join(" and ")}` + " order by r.started_at desc", rebuiltParams);
  return rows.map(mapRun);
}

export async function getRun(id: string): Promise<PipelineRun | null> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(runSelect + " where r.workspace_id = $1 and r.id = $2", [
    workspaceId,
    routeId(id),
  ]);
  return rows[0] ? mapRun(rows[0]) : null;
}

export async function createRun(input: {
  projectId: string;
  name: string;
  status: PipelineRun["status"];
  durationMs: number;
  startedAt: string;
  ref: string;
  commitLabel: string;
  triggeredBy: string;
}): Promise<PipelineRun> {
  await ready();
  const id = newId();
  await sql(
    `insert into pipeline_runs
      (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id, log_text, executed)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'',false)`,
    [
      id,
      input.projectId,
      input.name,
      input.status,
      input.startedAt,
      input.durationMs,
      input.ref,
      input.commitLabel,
      input.triggeredBy,
      await currentWorkspaceId(),
    ],
  );
  await markCustomData();
  await evaluateAlerts();
  const run = await getRun(id);
  if (!run) throw new Error("Run was not stored");
  return run;
}

export async function listDeployments(projectId?: string): Promise<Deployment[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = projectId
    ? await sql<Record<string, unknown>>(
        `select d.*, p.key as project_key from deployments d join projects p on p.id = d.project_id
         where d.workspace_id = $1 and d.project_id = $2 order by d.deployed_at desc`,
        [workspaceId, projectId],
      )
    : await sql<Record<string, unknown>>(
        `select d.*, p.key as project_key from deployments d join projects p on p.id = d.project_id
         where d.workspace_id = $1
         order by d.deployed_at desc`,
        [workspaceId],
      );
  return rows.map((row) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    projectKey: String(row.project_key),
    environment: String(row.environment),
    status: String(row.status),
    deployedAt: iso(row.deployed_at),
    runId: row.run_id ? String(row.run_id) : null,
    commitSha: String(row.commit_sha ?? ""),
    url: String(row.url ?? ""),
    triggeredBy: String(row.triggered_by ?? ""),
    logText: String(row.log_text ?? ""),
  }));
}

export async function listServices(projectId?: string): Promise<ServiceHealth[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = projectId
    ? await sql<Record<string, unknown>>(serviceSelect + " where s.workspace_id = $1 and s.project_id = $2 order by s.name", [workspaceId, projectId])
    : await sql<Record<string, unknown>>(serviceSelect + " where s.workspace_id = $1 order by p.key, s.name", [workspaceId]);
  return rows.map(mapService);
}

export async function listEvents(filters?: {
  projectId?: string;
  level?: string;
  query?: string;
  since?: Date;
}): Promise<EventRecord[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const clauses: string[] = ["e.workspace_id = $1"];
  const params: unknown[] = [workspaceId];
  if (filters?.projectId) {
    params.push(filters.projectId);
    clauses.push(`e.project_id = $${params.length}`);
  }
  if (filters?.level) {
    params.push(filters.level);
    clauses.push(`e.level = $${params.length}`);
  }
  if (filters?.query) {
    params.push(`%${filters.query}%`);
    clauses.push(`e.message ilike $${params.length}`);
  }
  const status = await billingStatus();
  const since = status.fullAccess
    ? filters?.since
    : new Date(Math.max(filters?.since?.getTime() ?? 0, freeLogCutoff().getTime()));
  if (since) {
    params.push(since.toISOString());
    clauses.push(`e.recorded_at >= $${params.length}`);
  }
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  const rows = await sql<Record<string, unknown>>(eventSelect + where + " order by e.recorded_at desc limit 300", params);
  return rows.map(mapEvent);
}

export async function createEvent(input: {
  projectId: string | null;
  serviceId: string | null;
  level: EventRecord["level"];
  message: string;
  source: string;
  recordedAt: string;
}): Promise<EventRecord> {
  await ready();
  const id = newId();
  await sql(
    `insert into events (id, project_id, service_id, level, message, source, recorded_at, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, input.projectId, input.serviceId, input.level, input.message, input.source, input.recordedAt, await currentWorkspaceId()],
  );
  await markCustomData();
  await evaluateAlerts();
  const events = await listEvents();
  const created = events.find((event) => event.id === id);
  if (!created) throw new Error("Event was not stored");
  return created;
}

export async function createMetric(input: {
  projectId: string | null;
  serviceId: string | null;
  name: string;
  value: number;
  recordedAt: string;
}): Promise<MetricPoint> {
  await ready();
  const point: MetricPoint = {
    id: newId(),
    projectId: input.projectId,
    serviceId: input.serviceId,
    name: input.name,
    value: input.value,
    recordedAt: input.recordedAt,
  };
  await sql(
    "insert into metric_points (id, project_id, service_id, name, value, recorded_at, workspace_id) values ($1,$2,$3,$4,$5,$6,$7)",
    [point.id, point.projectId, point.serviceId, point.name, point.value, point.recordedAt, await currentWorkspaceId()],
  );
  if (input.serviceId && (input.name === "latency_ms" || input.name === "error_rate")) {
    if (input.name === "latency_ms") {
      await sql("update services set latency_ms = $2, checked_at = $3 where id = $1", [
        input.serviceId,
        Math.round(input.value),
        input.recordedAt,
      ]);
    } else {
      const status = input.value >= 0.05 ? "down" : input.value >= 0.02 ? "degraded" : "healthy";
      await sql("update services set error_rate = $2, status = $3, checked_at = $4 where id = $1", [
        input.serviceId,
        input.value,
        status,
        input.recordedAt,
      ]);
    }
  }
  await markCustomData();
  await evaluateAlerts();
  return point;
}

export async function listMetrics(name: string, since: Date, projectId?: string): Promise<MetricPoint[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = projectId
    ? await sql<Record<string, unknown>>(
        `select * from metric_points where workspace_id = $1 and name = $2 and recorded_at >= $3 and project_id = $4 order by recorded_at`,
        [workspaceId, name, since.toISOString(), projectId],
      )
    : await sql<Record<string, unknown>>(
        `select * from metric_points where workspace_id = $1 and name = $2 and recorded_at >= $3 order by recorded_at`,
        [workspaceId, name, since.toISOString()],
      );
  return rows.map((row) => ({
    id: String(row.id),
    projectId: row.project_id ? String(row.project_id) : null,
    serviceId: row.service_id ? String(row.service_id) : null,
    name: String(row.name),
    value: num(row.value),
    recordedAt: iso(row.recorded_at),
  }));
}

export async function listAlertRules(): Promise<AlertRule[]> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    `select r.*, p.key as project_key
     from alert_rules r
     left join projects p on p.id = r.project_id
     where r.workspace_id = $1
     order by r.name`,
    [workspaceId],
  );
  return rows.map(mapRule);
}

export async function listFirings(status?: "firing" | "resolved"): Promise<AlertFiring[]> {
  await ready();
  return listFiringsRaw(status);
}

export async function createAlertRule(input: {
  name: string;
  kind: AlertRule["kind"];
  projectId: string | null;
  threshold: number;
  windowMinutes: number;
}): Promise<AlertRule> {
  await ready();
  await assertAlertRuleCapacity();
  const id = newId();
  await sql(
    `insert into alert_rules (id, name, kind, project_id, threshold, window_minutes, enabled, created_at, workspace_id)
     values ($1,$2,$3,$4,$5,$6,true,$7,$8)`,
    [id, input.name, input.kind, input.projectId, input.threshold, input.windowMinutes, new Date().toISOString(), await currentWorkspaceId()],
  );
  await markCustomData();
  await evaluateAlerts();
  const rules = await listAlertRules();
  const created = rules.find((rule) => rule.id === id);
  if (!created) throw new Error("Alert rule was not stored");
  return created;
}

export async function setAlertEnabled(id: string, enabled: boolean): Promise<AlertRule> {
  await ready();
  await sql("update alert_rules set enabled = $2 where id = $1 and workspace_id = $3", [id, enabled, await currentWorkspaceId()]);
  await markCustomData();
  await evaluateAlerts();
  const rules = await listAlertRules();
  const rule = rules.find((item) => item.id === id);
  if (!rule) throw new InputError("Alert rule not found");
  return rule;
}

export async function evaluateAlerts(): Promise<AlertFiring[]> {
  const workspaceId = await currentWorkspaceId();
  const rules = (
    await sql<Record<string, unknown>>(
      `select r.*, p.key as project_key from alert_rules r left join projects p on p.id = r.project_id where r.workspace_id = $1`,
      [workspaceId],
    )
  ).map(mapRule);
  const [runs, issues, events, services] = await Promise.all([
    listRunsRaw(),
    listIssuesRaw(),
    listEventsRaw(),
    listServicesRaw(),
  ]);
  const now = new Date();
  for (const rule of rules) {
    const open = await sql<Record<string, unknown>>(
      "select * from alert_firings where rule_id = $1 and status = 'firing' order by fired_at desc limit 1",
      [rule.id],
    );
    if (!rule.enabled) {
      if (open[0]) {
        await sql("update alert_firings set status = 'resolved', resolved_at = $2 where id = $1", [
          open[0].id,
          now.toISOString(),
        ]);
      }
      continue;
    }
    const verdict = evaluateRule(rule, { now, runs, issues, events, services });
    if (verdict.firing && !open[0]) {
      const firingId = newId();
      await sql(
        `insert into alert_firings (id, rule_id, status, message, fired_at, resolved_at, workspace_id)
         values ($1,$2,'firing',$3,$4,null,$5)`,
        [firingId, rule.id, verdict.message, now.toISOString(), workspaceId],
      );
      const { deliverFiring } = await import("./delivery");
      await deliverFiring(firingId, verdict.message);
    } else if (verdict.firing && open[0]) {
      await sql("update alert_firings set message = $2 where id = $1", [open[0].id, verdict.message]);
    } else if (!verdict.firing && open[0]) {
      await sql("update alert_firings set status = 'resolved', resolved_at = $2, message = $3 where id = $1", [
        open[0].id,
        now.toISOString(),
        verdict.message,
      ]);
    }
  }
  return listFiringsRaw("firing");
}

export async function importPayload(payload: ImportPayload): Promise<ImportResult> {
  await ready();
  const status = await billingStatus();
  const total =
    payload.events.length + payload.metrics.length + payload.runs.length + payload.deployments.length;
  if (!status.fullAccess && total > FREE_LIMITS.importRows) {
    throw new InputError(`The free plan can import up to ${FREE_LIMITS.importRows} rows at a time`);
  }
  const projects = await listProjects();
  const services = await listServices();
  const result: ImportResult = { events: 0, metrics: 0, runs: 0, deployments: 0 };

  const resolveProject = (ref: string): Project => {
    const match = projects.find(
      (project) => project.key === ref.toUpperCase() || project.name.toLowerCase() === ref.toLowerCase(),
    );
    if (!match) throw new InputError(`Unknown project: ${ref}`);
    return match;
  };
  const resolveService = (projectId: string, name?: string): string | null => {
    if (!name) return null;
    return services.find((service) => service.projectId === projectId && service.name === name)?.id ?? null;
  };

  for (const event of payload.events) {
    const project = resolveProject(event.project);
    await createEvent({
      projectId: project.id,
      serviceId: resolveService(project.id, event.service),
      level: event.level,
      message: event.message,
      source: event.source,
      recordedAt: event.recordedAt,
    });
    result.events += 1;
  }
  for (const metric of payload.metrics) {
    const project = resolveProject(metric.project);
    await createMetric({
      projectId: project.id,
      serviceId: resolveService(project.id, metric.service),
      name: metric.name,
      value: metric.value,
      recordedAt: metric.recordedAt,
    });
    result.metrics += 1;
  }
  for (const run of payload.runs) {
    const project = resolveProject(run.project);
    await createRun({
      projectId: project.id,
      name: run.name,
      status: run.status,
      durationMs: run.durationMs,
      startedAt: run.startedAt,
      ref: run.ref,
      commitLabel: run.commitLabel,
      triggeredBy: run.triggeredBy,
    });
    result.runs += 1;
  }
  for (const deployment of payload.deployments) {
    const project = resolveProject(deployment.project);
    await sql(
      "insert into deployments (id, project_id, environment, status, deployed_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
      [newId(), project.id, deployment.environment, deployment.status, deployment.deployedAt, await currentWorkspaceId()],
    );
    result.deployments += 1;
  }
  await markCustomData();
  await evaluateAlerts();
  return result;
}

export async function dashboard(range: TimeRange, projectKey?: string | null): Promise<DashboardSnapshot> {
  await ready();
  const status = await billingStatus();
  const effectiveRange = !status.fullAccess && range === "30d" ? "7d" : range;
  const project = projectKey ? await getProjectByKey(projectKey) : null;
  const since = rangeStart(effectiveRange);
  range = effectiveRange;
  const runs = (await listRuns(project ? { projectId: project.id } : undefined)).filter(
    (run) => new Date(run.startedAt) >= since,
  );
  const deployments = (await listDeployments(project?.id)).filter((item) => new Date(item.deployedAt) >= since);
  const issues = await listIssues(project?.id);
  const services = await listServices(project?.id);
  const events = await listEvents({ projectId: project?.id, since });
  const latency = await listMetrics("latency_ms", since, project?.id);
  const finished = runs.filter((run) => run.status === "passed" || run.status === "failed");

  return {
    range,
    projectKey: project?.key ?? null,
    successRate: successRate(runs),
    medianDurationMs: median(finished.map((run) => run.durationMs)),
    deployCount: deployments.filter((item) => item.status === "passed").length,
    openIssues: issues.filter((issue) => issue.status !== "done").length,
    healthyServices: services.filter((service) => service.status === "healthy").length,
    serviceCount: services.length,
    failedRuns: runs.filter((run) => run.status === "failed").length,
    runCount: runs.length,
    successSeries: seriesFromBuckets(range, runSuccessStamps(runs), "rate"),
    durationSeries: seriesFromBuckets(
      range,
      finished.map((run) => ({ at: run.startedAt, value: run.durationMs })),
      "avg",
    ),
    deploySeries: seriesFromBuckets(
      range,
      deployments.filter((item) => item.status === "passed").map((item) => ({ at: item.deployedAt, value: 1 })),
      "sum",
    ),
    errorSeries: seriesFromBuckets(
      range,
      events.filter((event) => event.level === "error").map((event) => ({ at: event.recordedAt, value: 1 })),
      "sum",
    ),
    latencySeries: seriesFromBuckets(
      range,
      latency.map((point) => ({ at: point.recordedAt, value: point.value })),
      "avg",
    ),
    services,
  };
}

export async function bench(): Promise<BenchSnapshot> {
  await ready();
  const [projects, issues, reviews, runs, services, events, firings, meta] = await Promise.all([
    listProjects(),
    listIssues(),
    listReviews(),
    listRuns(),
    listServices(),
    listEvents(),
    listFirings("firing"),
    sql<{ key: string; value: string }>("select key, value from workspace_meta where workspace_id = $1", [await currentWorkspaceId()]),
  ]);
  const metaMap = Object.fromEntries(meta.map((row) => [row.key, row.value]));
  const since = rangeStart("7d");
  return {
    workshopName: metaMap.workshop_name || "Workshop",
    sampleData: metaMap.sample_data === "true",
    openIssues: issues.filter((issue) => issue.status !== "done").length,
    waitingReviews: reviews.filter((review) => review.status === "open" || review.status === "changes_requested").length,
    failedRuns: runs.filter((run) => run.status === "failed" && new Date(run.startedAt) >= since).length,
    firingAlerts: firings.length,
    projects: projects.map((project) => ({
      ...project,
      openIssues: issues.filter((issue) => issue.projectId === project.id && issue.status !== "done").length,
      lastRunStatus: runs.find((run) => run.projectId === project.id)?.status ?? null,
    })),
    services,
    recentRuns: runs.slice(0, 6),
    recentEvents: events.slice(0, 6),
    firings,
  };
}

export async function workshopMeta(): Promise<{ name: string; sampleData: boolean }> {
  await ready();
  const workspaceId = await currentWorkspaceId();
  const meta = await sql<{ key: string; value: string }>("select key, value from workspace_meta where workspace_id = $1", [workspaceId]);
  const map = Object.fromEntries(meta.map((row) => [row.key, row.value]));
  return { name: map.workshop_name || "Workshop", sampleData: map.sample_data === "true" };
}

async function assertProjectCapacity(): Promise<void> {
  const status = await billingStatus();
  if (status.fullAccess) return;
  const rows = await sql<{ count: string | number }>("select count(*)::int as count from projects where workspace_id = $1", [await currentWorkspaceId()]);
  if (num(rows[0]?.count ?? 0) >= FREE_LIMITS.projects) {
    throw new InputError(`The free plan includes up to ${FREE_LIMITS.projects} projects`);
  }
}

async function assertAlertRuleCapacity(): Promise<void> {
  const status = await billingStatus();
  if (status.fullAccess) return;
  const rows = await sql<{ count: string | number }>("select count(*)::int as count from alert_rules where workspace_id = $1", [await currentWorkspaceId()]);
  if (num(rows[0]?.count ?? 0) >= FREE_LIMITS.alertRules) {
    throw new InputError(`The free plan includes up to ${FREE_LIMITS.alertRules} alert rules`);
  }
}

export type EnterpriseInquiry = {
  id: string;
  name: string;
  organization: string;
  replyAddress: string;
  message: string;
  createdAt: string;
};

export async function listEnterpriseInquiries(): Promise<EnterpriseInquiry[]> {
  await ready();
  const rows = await sql<Record<string, unknown>>(
    "select * from enterprise_inquiries where workspace_id = $1 order by created_at desc",
    [await currentWorkspaceId()],
  );
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    organization: String(row.organization),
    replyAddress: String(row.reply_address ?? ""),
    message: String(row.message),
    createdAt: iso(row.created_at),
  }));
}

export async function createEnterpriseInquiry(input: {
  name: string;
  organization: string;
  replyAddress: string;
  message: string;
}): Promise<EnterpriseInquiry> {
  await ready();
  const inquiry: EnterpriseInquiry = {
    id: newId(),
    name: input.name,
    organization: input.organization,
    replyAddress: input.replyAddress,
    message: input.message,
    createdAt: new Date().toISOString(),
  };
  await sql(
    `insert into enterprise_inquiries (id, name, organization, reply_address, message, created_at, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [inquiry.id, inquiry.name, inquiry.organization, inquiry.replyAddress, inquiry.message, inquiry.createdAt, await currentWorkspaceId()],
  );
  return inquiry;
}

async function markCustomData(): Promise<void> {
  await sql(
    `insert into workspace_meta (workspace_id, key, value) values ($1, 'sample_data', 'false')
     on conflict (workspace_id, key) do update set value = 'false'`,
    [await currentWorkspaceId()],
  );
}

async function listRunsRaw(): Promise<PipelineRun[]> {
  const rows = await sql<Record<string, unknown>>(runSelect + " where r.workspace_id = $1 order by r.started_at desc", [await currentWorkspaceId()]);
  return rows.map(mapRun);
}

async function listIssuesRaw(): Promise<Issue[]> {
  const rows = await sql<Record<string, unknown>>(issueSelect + " where i.workspace_id = $1 order by i.number", [await currentWorkspaceId()]);
  return rows.map(mapIssue);
}

async function listEventsRaw(): Promise<EventRecord[]> {
  const rows = await sql<Record<string, unknown>>(eventSelect + " where e.workspace_id = $1 order by e.recorded_at desc", [await currentWorkspaceId()]);
  return rows.map(mapEvent);
}

async function listServicesRaw(): Promise<ServiceHealth[]> {
  const rows = await sql<Record<string, unknown>>(serviceSelect + " where s.workspace_id = $1 order by s.name", [await currentWorkspaceId()]);
  return rows.map(mapService);
}

async function listFiringsRaw(status?: "firing" | "resolved"): Promise<AlertFiring[]> {
  const rows = status
    ? await sql<Record<string, unknown>>(firingSelect + " where f.workspace_id = $1 and f.status = $2 order by f.fired_at desc", [await currentWorkspaceId(), status])
    : await sql<Record<string, unknown>>(firingSelect + " where f.workspace_id = $1 order by f.fired_at desc", [await currentWorkspaceId()]);
  return rows.map(mapFiring);
}

const issueSelect = `
  select i.*, p.key as project_key, p.name as project_name, pe.name as assignee_name
  from issues i
  join projects p on p.id = i.project_id
  left join people pe on pe.id = i.assignee_id
`;

const reviewSelect = `
  select r.*, p.key as project_key, p.name as project_name,
         a.name as author_name, v.name as reviewer_name,
         i.number as issue_number, i.title as issue_title
  from reviews r
  join projects p on p.id = r.project_id
  left join people a on a.id = r.author_id
  left join people v on v.id = r.reviewer_id
  left join issues i on i.id = r.issue_id
`;

const runSelect = `
  select r.*, p.key as project_key, p.name as project_name
  from pipeline_runs r
  join projects p on p.id = r.project_id
`;

const serviceSelect = `
  select s.*, p.key as project_key, p.name as project_name
  from services s
  join projects p on p.id = s.project_id
`;

const eventSelect = `
  select e.*, p.key as project_key, s.name as service_name
  from events e
  left join projects p on p.id = e.project_id
  left join services s on s.id = e.service_id
`;

const firingSelect = `
  select f.*, r.name as rule_name, r.kind
  from alert_firings f
  join alert_rules r on r.id = f.rule_id
`;

function mapProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    key: String(row.key),
    name: String(row.name),
    summary: String(row.summary),
    accent: String(row.accent),
    createdAt: iso(row.created_at),
  };
}

function mapIssue(row: Record<string, unknown>): Issue {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectKey: String(row.project_key),
    projectName: String(row.project_name),
    number: num(row.number),
    title: String(row.title),
    body: String(row.body),
    status: row.status as Issue["status"],
    priority: row.priority as Issue["priority"],
    assigneeId: row.assignee_id ? String(row.assignee_id) : null,
    assigneeName: row.assignee_name ? String(row.assignee_name) : null,
    labels: splitLabels(String(row.labels ?? "")),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapReview(row: Record<string, unknown>): Review {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectKey: String(row.project_key),
    projectName: String(row.project_name),
    number: num(row.number),
    title: String(row.title),
    summary: String(row.summary),
    authorId: row.author_id ? String(row.author_id) : null,
    authorName: row.author_name ? String(row.author_name) : null,
    reviewerId: row.reviewer_id ? String(row.reviewer_id) : null,
    reviewerName: row.reviewer_name ? String(row.reviewer_name) : null,
    sourceRef: String(row.source_ref),
    targetRef: String(row.target_ref),
    status: row.status as Review["status"],
    issueId: row.issue_id ? String(row.issue_id) : null,
    issueNumber: row.issue_number === null || row.issue_number === undefined ? null : num(row.issue_number),
    issueTitle: row.issue_title ? String(row.issue_title) : null,
    repositoryId: row.repository_id ? String(row.repository_id) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapRun(row: Record<string, unknown>): PipelineRun {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectKey: String(row.project_key),
    projectName: String(row.project_name),
    name: String(row.name),
    status: row.status as PipelineRun["status"],
    startedAt: iso(row.started_at),
    durationMs: num(row.duration_ms),
    ref: String(row.ref),
    commitLabel: String(row.commit_label),
    triggeredBy: String(row.triggered_by),
    logText: String(row.log_text ?? ""),
    executed: bool(row.executed),
    repositoryId: row.repository_id ? String(row.repository_id) : null,
  };
}

function mapService(row: Record<string, unknown>): ServiceHealth {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectKey: String(row.project_key),
    projectName: String(row.project_name),
    name: String(row.name),
    status: row.status as ServiceHealth["status"],
    latencyMs: num(row.latency_ms),
    errorRate: num(row.error_rate),
    checkedAt: iso(row.checked_at),
    lastSource: String(row.last_source ?? "stored"),
    stale:
      bool(row.stale) ||
      ((String(row.last_source ?? "") === "http" || String(row.last_source ?? "") === "agent") &&
        Date.now() - new Date(iso(row.checked_at)).getTime() > 2 * 60 * 1000),
  };
}

function mapEvent(row: Record<string, unknown>): EventRecord {
  return {
    id: String(row.id),
    projectId: row.project_id ? String(row.project_id) : null,
    projectKey: row.project_key ? String(row.project_key) : null,
    serviceId: row.service_id ? String(row.service_id) : null,
    serviceName: row.service_name ? String(row.service_name) : null,
    level: row.level as EventRecord["level"],
    message: String(row.message),
    source: String(row.source),
    recordedAt: iso(row.recorded_at),
  };
}

function mapRule(row: Record<string, unknown>): AlertRule {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as AlertRule["kind"],
    projectId: row.project_id ? String(row.project_id) : null,
    projectKey: row.project_key ? String(row.project_key) : null,
    threshold: num(row.threshold),
    windowMinutes: num(row.window_minutes),
    enabled: bool(row.enabled),
    createdAt: iso(row.created_at),
  };
}

function mapFiring(row: Record<string, unknown>): AlertFiring {
  return {
    id: String(row.id),
    ruleId: String(row.rule_id),
    ruleName: String(row.rule_name),
    kind: row.kind as AlertFiring["kind"],
    status: row.status as AlertFiring["status"],
    message: String(row.message),
    firedAt: iso(row.fired_at),
    resolvedAt: row.resolved_at ? iso(row.resolved_at) : null,
  };
}

export { closeDb, execSql };
