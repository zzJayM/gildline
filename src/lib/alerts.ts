import { successRate } from "./metrics";
import type { AlertKind, AlertRule, EventRecord, Issue, PipelineRun, ServiceHealth } from "./types";

export type AlertContext = {
  now: Date;
  runs: PipelineRun[];
  issues: Issue[];
  events: EventRecord[];
  services: ServiceHealth[];
};

export type AlertVerdict = {
  firing: boolean;
  message: string;
};

function windowStart(rule: AlertRule, now: Date): Date {
  return new Date(now.getTime() - rule.windowMinutes * 60 * 1000);
}

function forProject<T extends { projectId: string | null }>(rows: T[], projectId: string | null): T[] {
  if (!projectId) return rows;
  return rows.filter((row) => row.projectId === projectId);
}

export function evaluateRule(rule: AlertRule, context: AlertContext): AlertVerdict {
  const start = windowStart(rule, context.now);
  const runs = forProject(context.runs, rule.projectId).filter((run) => new Date(run.startedAt) >= start);
  const events = forProject(context.events, rule.projectId).filter((event) => new Date(event.recordedAt) >= start);
  const issues = forProject(context.issues, rule.projectId);
  const services = forProject(context.services, rule.projectId);

  switch (rule.kind) {
    case "failed_runs": {
      const failed = runs.filter((run) => run.status === "failed").length;
      return {
        firing: failed >= rule.threshold,
        message: `${failed} failed run${failed === 1 ? "" : "s"} in the last ${rule.windowMinutes} minutes`,
      };
    }
    case "success_rate": {
      const rate = successRate(runs);
      if (rate === null) {
        return { firing: false, message: "No finished runs in the window" };
      }
      const percent = Math.round(rate * 1000) / 10;
      return {
        firing: rate * 100 < rule.threshold,
        message: `Build success is ${percent}% over the last ${rule.windowMinutes} minutes`,
      };
    }
    case "error_rate": {
      const worst = services.reduce((max, service) => Math.max(max, service.errorRate), 0);
      const percent = Math.round(worst * 1000) / 10;
      return {
        firing: worst * 100 >= rule.threshold,
        message: `Highest service error rate is ${percent}%`,
      };
    }
    case "open_issues": {
      const open = issues.filter((issue) => issue.status !== "done").length;
      return {
        firing: open >= rule.threshold,
        message: `${open} open issue${open === 1 ? "" : "s"} on the board`,
      };
    }
    case "error_logs": {
      const errors = events.filter((event) => event.level === "error").length;
      return {
        firing: errors >= rule.threshold,
        message: `${errors} error log${errors === 1 ? "" : "s"} in the last ${rule.windowMinutes} minutes`,
      };
    }
  }
}

export function kindNeedsWindow(kind: AlertKind): boolean {
  return kind !== "open_issues" && kind !== "error_rate";
}
