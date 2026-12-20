export const ISSUE_STATUSES = ["backlog", "in_progress", "review", "done"] as const;
export const ISSUE_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const REVIEW_STATUSES = ["open", "approved", "changes_requested", "landed", "closed"] as const;
export const RUN_STATUSES = ["passed", "failed", "running", "stopped"] as const;
export const SERVICE_STATUSES = ["healthy", "degraded", "down"] as const;
export const EVENT_LEVELS = ["debug", "info", "warn", "error"] as const;
export const ALERT_KINDS = [
  "failed_runs",
  "success_rate",
  "error_rate",
  "open_issues",
  "error_logs",
] as const;
export const TIME_RANGES = ["1d", "7d", "30d"] as const;

export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export type RunStatus = (typeof RUN_STATUSES)[number];
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];
export type EventLevel = (typeof EVENT_LEVELS)[number];
export type AlertKind = (typeof ALERT_KINDS)[number];
export type TimeRange = (typeof TIME_RANGES)[number];

export type Person = {
  id: string;
  name: string;
  role: string;
};

export type Project = {
  id: string;
  key: string;
  name: string;
  summary: string;
  accent: string;
  createdAt: string;
};

export type Issue = {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  number: number;
  title: string;
  body: string;
  status: IssueStatus;
  priority: IssuePriority;
  assigneeId: string | null;
  assigneeName: string | null;
  labels: string[];
  createdAt: string;
  updatedAt: string;
};

export type IssueNote = {
  id: string;
  issueId: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: string;
};

export type Review = {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  number: number;
  title: string;
  summary: string;
  authorId: string | null;
  authorName: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  sourceRef: string;
  targetRef: string;
  status: ReviewStatus;
  issueId: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
  repositoryId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PipelineRun = {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  name: string;
  status: RunStatus;
  startedAt: string;
  durationMs: number;
  ref: string;
  commitLabel: string;
  triggeredBy: string;
  logText: string;
  executed: boolean;
  repositoryId: string | null;
};

export type Deployment = {
  id: string;
  projectId: string;
  projectKey: string;
  environment: string;
  status: string;
  deployedAt: string;
  runId?: string | null;
  commitSha?: string;
  url?: string;
  triggeredBy?: string;
  logText?: string;
};

export type ServiceHealth = {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  name: string;
  status: ServiceStatus;
  latencyMs: number;
  errorRate: number;
  checkedAt: string;
  lastSource: string;
  stale: boolean;
};

export type MetricPoint = {
  id: string;
  projectId: string | null;
  serviceId: string | null;
  name: string;
  value: number;
  recordedAt: string;
};

export type EventRecord = {
  id: string;
  projectId: string | null;
  projectKey: string | null;
  serviceId: string | null;
  serviceName: string | null;
  level: EventLevel;
  message: string;
  source: string;
  recordedAt: string;
};

export type AlertRule = {
  id: string;
  name: string;
  kind: AlertKind;
  projectId: string | null;
  projectKey: string | null;
  threshold: number;
  windowMinutes: number;
  enabled: boolean;
  createdAt: string;
};

export type AlertFiring = {
  id: string;
  ruleId: string;
  ruleName: string;
  kind: AlertKind;
  status: "firing" | "resolved";
  message: string;
  firedAt: string;
  resolvedAt: string | null;
};

export type SeriesPoint = {
  label: string;
  value: number;
};

export type DashboardSnapshot = {
  range: TimeRange;
  projectKey: string | null;
  successRate: number | null;
  medianDurationMs: number | null;
  deployCount: number;
  openIssues: number;
  healthyServices: number;
  serviceCount: number;
  failedRuns: number;
  runCount: number;
  successSeries: SeriesPoint[];
  durationSeries: SeriesPoint[];
  deploySeries: SeriesPoint[];
  errorSeries: SeriesPoint[];
  latencySeries: SeriesPoint[];
  services: ServiceHealth[];
};

export type BenchSnapshot = {
  workshopName: string;
  sampleData: boolean;
  openIssues: number;
  waitingReviews: number;
  failedRuns: number;
  firingAlerts: number;
  projects: Array<Project & { openIssues: number; lastRunStatus: RunStatus | null }>;
  services: ServiceHealth[];
  recentRuns: PipelineRun[];
  recentEvents: EventRecord[];
  firings: AlertFiring[];
};

export type ImportResult = {
  events: number;
  metrics: number;
  runs: number;
  deployments: number;
};
