import type {
  AlertKind,
  EventLevel,
  IssuePriority,
  IssueStatus,
  ReviewStatus,
  RunStatus,
  ServiceStatus,
} from "./types";

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export function formatPercent(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "—";
  return `${Math.round(value * 1000) / 10}%`;
}

export function formatWhen(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatRelative(iso: string, now = new Date()): string {
  const delta = now.getTime() - new Date(iso).getTime();
  const minutes = Math.round(delta / 60000);
  if (Math.abs(minutes) < 1) return "just now";
  if (Math.abs(minutes) < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 36) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function issueStatusLabel(status: IssueStatus): string {
  switch (status) {
    case "backlog":
      return "Backlog";
    case "in_progress":
      return "In progress";
    case "review":
      return "Review";
    case "done":
      return "Done";
  }
}

export function priorityLabel(priority: IssuePriority): string {
  return priority[0].toUpperCase() + priority.slice(1);
}

export function reviewStatusLabel(status: ReviewStatus): string {
  switch (status) {
    case "open":
      return "Open";
    case "approved":
      return "Approved";
    case "changes_requested":
      return "Changes asked";
    case "landed":
      return "Landed";
    case "closed":
      return "Closed";
  }
}

export function runStatusLabel(status: RunStatus): string {
  switch (status) {
    case "passed":
      return "Passed";
    case "failed":
      return "Failed";
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
  }
}

export function serviceStatusLabel(status: ServiceStatus): string {
  switch (status) {
    case "healthy":
      return "Healthy";
    case "degraded":
      return "Degraded";
    case "down":
      return "Down";
  }
}

export function eventLevelLabel(level: EventLevel): string {
  return level[0].toUpperCase() + level.slice(1);
}

export function deliveryKindLabel(kind: string): string {
  if (kind === "email") return "Email";
  if (kind === "slack") return "Slack";
  if (kind === "pagerduty") return "PagerDuty";
  if (kind === "none") return "No destination";
  return kind;
}

export function deliveryStatusLabel(status: string): string {
  if (status === "not_configured") return "Not configured";
  if (status === "recorded") return "Recorded";
  if (status === "sent") return "Sent";
  if (status === "failed") return "Failed";
  return status;
}

export function alertKindLabel(kind: AlertKind): string {
  switch (kind) {
    case "failed_runs":
      return "Failed runs";
    case "success_rate":
      return "Build success rate";
    case "error_rate":
      return "Service error rate";
    case "open_issues":
      return "Open issues";
    case "error_logs":
      return "Error logs";
  }
}

export function splitLabels(value: string): string[] {
  return value
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
}

export function joinLabels(labels: string[]): string {
  return labels.map((label) => label.trim()).filter(Boolean).join(", ");
}
