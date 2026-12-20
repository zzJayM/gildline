import { newId, sql } from "./db";

function ago(hours: number, minutes = 0): string {
  return new Date(Date.now() - (hours * 60 + minutes) * 60 * 1000).toISOString();
}

function daysAgo(days: number, hour = 11): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 12, 0, 0);
  if (date.getTime() > Date.now() - 5 * 60 * 1000) {
    date.setTime(Date.now() - (20 + days) * 60 * 1000);
  }
  return date.toISOString();
}

export async function seedSampleWorkshop(workspaceId: string): Promise<void> {
  const sid = (value: string) => `${workspaceId}:${value}`;

  const people = [
    { id: "person-ada", name: "Ada Voss", role: "Product" },
    { id: "person-kenji", name: "Kenji Mori", role: "Engineering" },
    { id: "person-priya", name: "Priya Shah", role: "Engineering" },
    { id: "person-leo", name: "Leo Hart", role: "Operations" },
    { id: "person-mira", name: "Mira Chen", role: "Design" },
  ];
  for (const person of people) {
    await sql("insert into people (id, name, role, workspace_id) values ($1, $2, $3, $4)", [sid(person.id), person.name, person.role, workspaceId]);
  }

  const projects = [
    {
      id: "proj-harbor",
      key: "HARBOR",
      name: "Harbor Checkout",
      summary: "Booking and payment for the waterfront shop.",
      accent: "#8d6a32",
    },
    {
      id: "proj-notes",
      key: "NOTES",
      name: "Field Notes",
      summary: "A companion app for crews working away from the desk.",
      accent: "#2f5570",
    },
    {
      id: "proj-ledger",
      key: "LEDGER",
      name: "Night Ledger",
      summary: "Billing API that closes the day's accounts after hours.",
      accent: "#2c6a4e",
    },
  ];
  for (const project of projects) {
    await sql(
      "insert into projects (id, key, name, summary, accent, created_at, workspace_id) values ($1, $2, $3, $4, $5, $6, $7)",
      [sid(project.id), project.key, project.name, project.summary, project.accent, daysAgo(80), workspaceId],
    );
  }

  const issues: Array<{
    id: string;
    projectId: string;
    number: number;
    title: string;
    body: string;
    status: string;
    priority: string;
    assigneeId: string;
    labels: string;
    created: string;
    updated: string;
  }> = [
    {
      id: "issue-h1",
      projectId: "proj-harbor",
      number: 1,
      title: "Hold a table when payment is still pending",
      body: "Guests can lose a reserved table if the card check takes longer than a minute. Keep the hold until the payment either clears or is declined.",
      status: "in_progress",
      priority: "urgent",
      assigneeId: "person-kenji",
      labels: "checkout, reliability",
      created: daysAgo(6),
      updated: ago(5),
    },
    {
      id: "issue-h2",
      projectId: "proj-harbor",
      number: 2,
      title: "Show a calmer empty state on the receipt page",
      body: "When a receipt link expires, the page currently looks broken. Replace it with a short explanation and a way back to the booking.",
      status: "review",
      priority: "medium",
      assigneeId: "person-mira",
      labels: "design",
      created: daysAgo(4),
      updated: ago(18),
    },
    {
      id: "issue-h3",
      projectId: "proj-harbor",
      number: 3,
      title: "Retry tax lookup after a timeout",
      body: "A single timeout from the tax service fails the whole checkout. Retry twice, then fall back to the last known rate for that shop.",
      status: "backlog",
      priority: "high",
      assigneeId: "person-priya",
      labels: "checkout",
      created: daysAgo(3),
      updated: daysAgo(3),
    },
    {
      id: "issue-h4",
      projectId: "proj-harbor",
      number: 4,
      title: "Print the shop phone number on emailed receipts",
      body: "Support asked for a phone number on the receipt so guests can call the shop directly.",
      status: "done",
      priority: "low",
      assigneeId: "person-ada",
      labels: "receipts",
      created: daysAgo(12),
      updated: daysAgo(8),
    },
    {
      id: "issue-h5",
      projectId: "proj-harbor",
      number: 5,
      title: "Stop double-booking the last window seat",
      body: "Two guests can still claim the same seat if they pay within the same second. Serialize the hold for that seat.",
      status: "backlog",
      priority: "urgent",
      assigneeId: "person-kenji",
      labels: "checkout, reliability",
      created: ago(20),
      updated: ago(20),
    },
    {
      id: "issue-n1",
      projectId: "proj-notes",
      number: 1,
      title: "Keep draft notes when the radio drops",
      body: "Crews lose a half-written note when the connection flickers. Save drafts on the device and sync when the radio returns.",
      status: "in_progress",
      priority: "high",
      assigneeId: "person-priya",
      labels: "offline",
      created: daysAgo(9),
      updated: ago(9),
    },
    {
      id: "issue-n2",
      projectId: "proj-notes",
      number: 2,
      title: "Larger tap targets on the photo strip",
      body: "Gloves make the current photo thumbnails hard to hit. Increase the tap area without crowding the note.",
      status: "review",
      priority: "medium",
      assigneeId: "person-mira",
      labels: "design, mobile",
      created: daysAgo(5),
      updated: ago(26),
    },
    {
      id: "issue-n3",
      projectId: "proj-notes",
      number: 3,
      title: "Export a day's notes as a plain packet",
      body: "Supervisors want a single file they can archive at the end of a shift.",
      status: "backlog",
      priority: "medium",
      assigneeId: "person-ada",
      labels: "export",
      created: daysAgo(2),
      updated: daysAgo(2),
    },
    {
      id: "issue-n4",
      projectId: "proj-notes",
      number: 4,
      title: "Mark a note as handed off",
      body: "Add a simple handed-off mark so the next crew can see what was already passed along.",
      status: "done",
      priority: "low",
      assigneeId: "person-leo",
      labels: "workflow",
      created: daysAgo(16),
      updated: daysAgo(11),
    },
    {
      id: "issue-l1",
      projectId: "proj-ledger",
      number: 1,
      title: "Alert when the nightly close runs long",
      body: "The close job usually finishes in twelve minutes. Flag it when it passes twenty.",
      status: "in_progress",
      priority: "high",
      assigneeId: "person-leo",
      labels: "ops, billing",
      created: daysAgo(7),
      updated: ago(3),
    },
    {
      id: "issue-l2",
      projectId: "proj-ledger",
      number: 2,
      title: "Reconcile refunds that arrive after close",
      body: "A refund posted after midnight currently waits until the next close. Apply it to the open day with a clear note.",
      status: "backlog",
      priority: "high",
      assigneeId: "person-priya",
      labels: "billing",
      created: daysAgo(4),
      updated: daysAgo(4),
    },
    {
      id: "issue-l3",
      projectId: "proj-ledger",
      number: 3,
      title: "Document the retry budget for invoice mail",
      body: "Write down how many times invoice mail is retried and who is paged if it still fails.",
      status: "review",
      priority: "low",
      assigneeId: "person-ada",
      labels: "docs",
      created: daysAgo(8),
      updated: ago(30),
    },
    {
      id: "issue-l4",
      projectId: "proj-ledger",
      number: 4,
      title: "Hide internal account ids on customer statements",
      body: "Statements currently print an internal id that confuses customers.",
      status: "done",
      priority: "medium",
      assigneeId: "person-kenji",
      labels: "billing",
      created: daysAgo(18),
      updated: daysAgo(14),
    },
  ];

  for (const issue of issues) {
    await sql(
      `insert into issues
        (id, project_id, number, title, body, status, priority, assignee_id, labels, created_at, updated_at, workspace_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        sid(issue.id),
        sid(issue.projectId),
        issue.number,
        issue.title,
        issue.body,
        issue.status,
        issue.priority,
        sid(issue.assigneeId),
        issue.labels,
        issue.created,
        issue.updated,
        workspaceId,
      ],
    );
  }

  const notes = [
    {
      issueId: "issue-h1",
      authorId: "person-ada",
      body: "The shop lost two Friday bookings to this. Please keep the hold until the card check finishes.",
      created: daysAgo(5, 15),
    },
    {
      issueId: "issue-h1",
      authorId: "person-kenji",
      body: "Hold now lasts three minutes. I am watching the timeout path before I move this to review.",
      created: ago(6),
    },
    {
      issueId: "issue-n1",
      authorId: "person-leo",
      body: "North crew hit this twice on the ridge route. Drafts on the device would be enough for now.",
      created: daysAgo(7, 9),
    },
    {
      issueId: "issue-l1",
      authorId: "person-priya",
      body: "Last night the close took nineteen minutes. A twenty-minute flag would have caught it.",
      created: ago(4),
    },
  ];
  for (const note of notes) {
    await sql(
      "insert into issue_notes (id, issue_id, author_id, body, created_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
      [newId(), sid(note.issueId), sid(note.authorId), note.body, note.created, workspaceId],
    );
  }

  const reviews = [
    {
      id: "review-h1",
      projectId: "proj-harbor",
      number: 1,
      title: "Keep the table hold through a slow card check",
      summary: "Extends the seat hold and releases it only after a clear decline or a completed payment.",
      authorId: "person-kenji",
      reviewerId: "person-priya",
      source: "hold-through-payment",
      target: "main",
      status: "open",
      issueId: "issue-h1",
      created: ago(8),
    },
    {
      id: "review-h2",
      projectId: "proj-harbor",
      number: 2,
      title: "Calmer receipt page when a link expires",
      summary: "Replaces the blank receipt view with a short explanation and a path back to the booking.",
      authorId: "person-mira",
      reviewerId: "person-ada",
      source: "receipt-empty-state",
      target: "main",
      status: "approved",
      issueId: "issue-h2",
      created: ago(16),
    },
    {
      id: "review-n1",
      projectId: "proj-notes",
      number: 1,
      title: "Save Field Notes drafts on the device",
      summary: "Writes a local draft on every pause and syncs it when the radio returns.",
      authorId: "person-priya",
      reviewerId: "person-kenji",
      source: "offline-drafts",
      target: "main",
      status: "changes_requested",
      issueId: "issue-n1",
      created: ago(22),
    },
    {
      id: "review-n2",
      projectId: "proj-notes",
      number: 2,
      title: "Widen photo strip tap targets",
      summary: "Increases the hit area around each thumbnail for gloved use.",
      authorId: "person-mira",
      reviewerId: "person-ada",
      source: "photo-tap-targets",
      target: "main",
      status: "open",
      issueId: "issue-n2",
      created: ago(11),
    },
    {
      id: "review-l1",
      projectId: "proj-ledger",
      number: 1,
      title: "Flag a long nightly close",
      summary: "Records close duration and raises a watch event when the job passes twenty minutes.",
      authorId: "person-leo",
      reviewerId: "person-priya",
      source: "close-duration-flag",
      target: "main",
      status: "landed",
      issueId: "issue-l1",
      created: daysAgo(2, 16),
    },
    {
      id: "review-l2",
      projectId: "proj-ledger",
      number: 2,
      title: "Hide internal ids on statements",
      summary: "Removes the internal account id from the customer statement layout.",
      authorId: "person-kenji",
      reviewerId: "person-ada",
      source: "statement-ids",
      target: "main",
      status: "landed",
      issueId: "issue-l4",
      created: daysAgo(14, 13),
    },
  ];
  for (const review of reviews) {
    await sql(
      `insert into reviews
        (id, project_id, number, title, summary, author_id, reviewer_id, source_ref, target_ref, status, issue_id, created_at, updated_at, workspace_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        sid(review.id),
        sid(review.projectId),
        review.number,
        review.title,
        review.summary,
        sid(review.authorId),
        sid(review.reviewerId),
        review.source,
        review.target,
        review.status,
        sid(review.issueId),
        review.created,
        review.created,
        workspaceId,
      ],
    );
  }

  const runPlan: Array<{ projectId: string; name: string; failEvery: number }> = [
    { projectId: "proj-harbor", name: "verify-checkout", failEvery: 6 },
    { projectId: "proj-notes", name: "verify-notes", failEvery: 8 },
    { projectId: "proj-ledger", name: "verify-ledger", failEvery: 5 },
  ];
  let runIndex = 0;
  for (let day = 29; day >= 0; day -= 1) {
    for (const plan of runPlan) {
      runIndex += 1;
      const failed = runIndex % plan.failEvery === 0;
      const duration = 48000 + ((runIndex * 1700) % 90000) + (failed ? 25000 : 0);
      await sql(
        `insert into pipeline_runs
          (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          sid(`run-${plan.projectId}-${day}`),
          sid(plan.projectId),
          plan.name,
          failed ? "failed" : "passed",
          daysAgo(day, 8 + (runIndex % 6)),
          duration,
          failed ? "hotfix/close-window" : "main",
          `c${(1000 + runIndex).toString(16)}`,
          runIndex % 2 === 0 ? "Kenji Mori" : "Priya Shah",
          workspaceId,
        ],
      );
    }
  }
  await sql(
    `insert into pipeline_runs
      (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [sid("run-harbor-live"), sid("proj-harbor"), "verify-checkout", "running", ago(0, 4), 0, "hold-through-payment", "c4af", "Kenji Mori", workspaceId],
  );
  await sql(
    `insert into pipeline_runs
      (id, project_id, name, status, started_at, duration_ms, ref, commit_label, triggered_by, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [sid("run-ledger-recent-fail"), sid("proj-ledger"), "verify-ledger", "failed", ago(2, 10), 91000, "main", "c51e", "Leo Hart", workspaceId],
  );

  for (let day = 28; day >= 0; day -= 2) {
    await sql(
      "insert into deployments (id, project_id, environment, status, deployed_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
      [sid(`dep-harbor-${day}`), sid("proj-harbor"), "production", "passed", daysAgo(day, 17), workspaceId],
    );
    if (day % 4 === 0) {
      await sql(
        "insert into deployments (id, project_id, environment, status, deployed_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
        [sid(`dep-notes-${day}`), sid("proj-notes"), "production", "passed", daysAgo(day, 18), workspaceId],
      );
    }
    await sql(
      "insert into deployments (id, project_id, environment, status, deployed_at, workspace_id) values ($1,$2,$3,$4,$5,$6)",
      [sid(`dep-ledger-${day}`), sid("proj-ledger"), "production", day === 2 ? "failed" : "passed", daysAgo(day, 21), workspaceId],
    );
  }

  const services = [
    {
      id: "svc-harbor-web",
      projectId: "proj-harbor",
      name: "checkout-web",
      status: "healthy",
      latency: 142,
      errorRate: 0.006,
    },
    {
      id: "svc-harbor-pay",
      projectId: "proj-harbor",
      name: "payment-bridge",
      status: "degraded",
      latency: 410,
      errorRate: 0.028,
    },
    {
      id: "svc-notes-sync",
      projectId: "proj-notes",
      name: "notes-sync",
      status: "healthy",
      latency: 188,
      errorRate: 0.004,
    },
    {
      id: "svc-ledger-api",
      projectId: "proj-ledger",
      name: "ledger-api",
      status: "degraded",
      latency: 265,
      errorRate: 0.041,
    },
    {
      id: "svc-ledger-mail",
      projectId: "proj-ledger",
      name: "invoice-mail",
      status: "healthy",
      latency: 96,
      errorRate: 0.002,
    },
  ];
  for (const service of services) {
    await sql(
      `insert into services (id, project_id, name, status, latency_ms, error_rate, checked_at, workspace_id, last_source, stale)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'sample',false)`,
      [sid(service.id), sid(service.projectId), service.name, service.status, service.latency, service.errorRate, ago(0, 7), workspaceId],
    );
    for (let hour = 24 * 30; hour >= 0; hour -= 6) {
      const wobble = ((hour * 7 + service.latency) % 40) - 12;
      await sql(
        "insert into metric_points (id, project_id, service_id, name, value, recorded_at, workspace_id) values ($1,$2,$3,$4,$5,$6,$7)",
        [newId(), sid(service.projectId), sid(service.id), "latency_ms", Math.max(40, service.latency + wobble), ago(hour), workspaceId],
      );
      await sql(
        "insert into metric_points (id, project_id, service_id, name, value, recorded_at, workspace_id) values ($1,$2,$3,$4,$5,$6,$7)",
        [
          newId(),
          sid(service.projectId),
          sid(service.id),
          "error_rate",
          Math.max(0, service.errorRate + (((hour * 3) % 9) - 4) / 1000),
          ago(hour),
          workspaceId,
        ],
      );
    }
  }

  const events = [
    ["proj-harbor", "svc-harbor-pay", "error", "payment-bridge", "Card check timed out after 8s for booking HB-1842", ago(1, 12)],
    ["proj-harbor", "svc-harbor-pay", "warn", "payment-bridge", "Retrying card check for booking HB-1842", ago(1, 11)],
    ["proj-harbor", "svc-harbor-web", "info", "checkout-web", "Hold extended for booking HB-1842", ago(1, 10)],
    ["proj-harbor", "svc-harbor-web", "error", "checkout-web", "Tax lookup timed out for shop north-pier", ago(3, 4)],
    ["proj-harbor", "svc-harbor-web", "info", "checkout-web", "Receipt mailed for booking HB-1839", ago(5, 20)],
    ["proj-notes", "svc-notes-sync", "warn", "notes-sync", "North crew radio dropped during draft sync", ago(2, 40)],
    ["proj-notes", "svc-notes-sync", "info", "notes-sync", "Draft packet accepted from device FN-22", ago(2, 18)],
    ["proj-notes", "svc-notes-sync", "error", "notes-sync", "Photo strip upload failed for note 441", ago(6, 5)],
    ["proj-ledger", "svc-ledger-api", "error", "ledger-api", "Nightly close still running after 19 minutes", ago(2, 8)],
    ["proj-ledger", "svc-ledger-api", "error", "ledger-api", "Refund RF-220 arrived after the open day locked", ago(4, 15)],
    ["proj-ledger", "svc-ledger-mail", "warn", "invoice-mail", "Invoice mail retry 2 of 4 for statement ST-91", ago(7, 2)],
    ["proj-ledger", "svc-ledger-api", "info", "ledger-api", "Close finished for the previous open day", ago(20, 0)],
    ["proj-harbor", "svc-harbor-web", "debug", "checkout-web", "Seat map refreshed for Saturday dinner", ago(0, 35)],
    ["proj-notes", "svc-notes-sync", "info", "notes-sync", "Shift packet exported for ridge route", ago(9, 0)],
    ["proj-ledger", "svc-ledger-api", "error", "ledger-api", "Statement render missed an internal id guard", ago(0, 50)],
  ] as const;
  for (const event of events) {
    await sql(
      `insert into events (id, project_id, service_id, level, message, source, recorded_at, workspace_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [newId(), sid(event[0]), sid(event[1]), event[2], event[4], event[3], event[5], workspaceId],
    );
  }
  for (let day = 20; day >= 1; day -= 1) {
    await sql(
      `insert into events (id, project_id, service_id, level, message, source, recorded_at, workspace_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        newId(),
        sid(day % 2 === 0 ? "proj-harbor" : "proj-ledger"),
        sid(day % 2 === 0 ? "svc-harbor-web" : "svc-ledger-api"),
        day % 5 === 0 ? "error" : "info",
        day % 5 === 0 ? "Background check found a slow dependency" : "Routine health sample recorded",
        day % 2 === 0 ? "checkout-web" : "ledger-api",
        daysAgo(day, 6),
        workspaceId,
      ],
    );
  }

  const rules = [
    {
      id: "rule-ledger-errors",
      name: "Ledger error logs",
      kind: "error_logs",
      projectId: "proj-ledger",
      threshold: 2,
      window: 360,
    },
    {
      id: "rule-harbor-fail",
      name: "Harbor failed runs",
      kind: "failed_runs",
      projectId: "proj-harbor",
      threshold: 3,
      window: 10080,
    },
    {
      id: "rule-success",
      name: "Workshop build success",
      kind: "success_rate",
      projectId: null,
      threshold: 80,
      window: 10080,
    },
    {
      id: "rule-open",
      name: "Open work on the boards",
      kind: "open_issues",
      projectId: null,
      threshold: 20,
      window: 60,
    },
    {
      id: "rule-ledger-rate",
      name: "Ledger error rate",
      kind: "error_rate",
      projectId: "proj-ledger",
      threshold: 3,
      window: 60,
    },
  ];
  for (const rule of rules) {
    await sql(
      `insert into alert_rules (id, name, kind, project_id, threshold, window_minutes, enabled, created_at, workspace_id)
       values ($1,$2,$3,$4,$5,$6,true,$7,$8)`,
      [sid(rule.id), rule.name, rule.kind, rule.projectId ? sid(rule.projectId) : null, rule.threshold, rule.window, daysAgo(10), workspaceId],
    );
  }

  const harborRun = sid("run-proj-harbor-0");
  const harborCommit = "c8f1a2b";
  await sql("update pipeline_runs set commit_label = $2, ref = 'main' where id = $1 and workspace_id = $3", [
    harborRun,
    harborCommit,
    workspaceId,
  ]);
  await sql(
    `insert into reviews
      (id, project_id, number, title, summary, author_id, reviewer_id, source_ref, target_ref, status, issue_id, created_at, updated_at, workspace_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      sid("review-harbor-release"),
      sid("proj-harbor"),
      9,
      "Hold a table through payment",
      "Keeps the booking hold until the payment check finishes.",
      sid("person-kenji"),
      sid("person-ada"),
      harborCommit,
      "main",
      "landed",
      sid("issue-h1"),
      daysAgo(0, 9),
      daysAgo(0, 10),
      workspaceId,
    ],
  );
  await sql(
    `update deployments
     set run_id = $2, commit_sha = $3, triggered_by = 'Ada Voss'
     where id = $1 and workspace_id = $4`,
    [sid("dep-harbor-0"), harborRun, harborCommit, workspaceId],
  );

  await sql("insert into workspace_meta (workspace_id, key, value) values ($1, $2, $3)", [workspaceId, "workshop_name", "Marrow & Co."]);
  await sql("insert into workspace_meta (workspace_id, key, value) values ($1, $2, $3)", [workspaceId, "sample_data", "true"]);
}

export async function clearWorkshop(workspaceId: string): Promise<void> {
  const tables = [
    "status_page_services",
    "status_pages",
    "release_checks",
    "github_imports",
    "alert_deliveries",
    "alert_channels",
    "alert_firings",
    "alert_rules",
    "events",
    "metric_points",
    "monitors",
    "services",
    "deployments",
    "pipeline_runs",
    "review_comments",
    "review_approvals",
    "reviews",
    "issue_notes",
    "issues",
    "scan_findings",
    "scan_runs",
    "sites",
    "packages",
    "branch_rules",
    "build_definitions",
    "repositories",
    "data_sources",
    "spans",
    "traces",
    "dashboard_grants",
    "dashboards",
    "dashboard_folders",
    "installed_plugins",
    "projects",
    "people",
    "workspace_meta",
  ];
  for (const table of tables) {
    await sql(`delete from ${table} where workspace_id = $1`, [workspaceId]);
  }
}
