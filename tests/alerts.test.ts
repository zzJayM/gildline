import { describe, expect, it } from "vitest";
import { evaluateRule } from "../src/lib/alerts";
import { deliveryKindLabel, deliveryStatusLabel } from "../src/lib/format";
import type { AlertRule, EventRecord, Issue, PipelineRun, ServiceHealth } from "../src/lib/types";

const now = new Date("2026-12-20T12:00:00.000Z");

const rule = (kind: AlertRule["kind"], threshold: number): AlertRule => ({
  id: "rule",
  name: "Rule",
  kind,
  projectId: null,
  projectKey: null,
  threshold,
  windowMinutes: 60,
  enabled: true,
  createdAt: now.toISOString(),
});

describe("alert rules", () => {
  it("fires when failed runs meet the threshold", () => {
    const runs: PipelineRun[] = [
      {
        id: "1",
        projectId: "p",
        projectKey: "HARBOR",
        projectName: "Harbor",
        name: "verify",
        status: "failed",
        startedAt: "2026-12-20T11:30:00.000Z",
        durationMs: 1000,
        ref: "main",
        commitLabel: "a",
        triggeredBy: "test",
        logText: "",
        executed: false,
        repositoryId: null,
      },
    ];
    const verdict = evaluateRule(rule("failed_runs", 1), {
      now,
      runs,
      issues: [],
      events: [],
      services: [],
    });
    expect(verdict.firing).toBe(true);
  });

  it("fires when error logs cross the threshold", () => {
    const events: EventRecord[] = [
      {
        id: "e1",
        projectId: "p",
        projectKey: "LEDGER",
        serviceId: null,
        serviceName: null,
        level: "error",
        message: "close ran long",
        source: "ledger-api",
        recordedAt: "2026-12-20T11:40:00.000Z",
      },
    ];
    const verdict = evaluateRule(rule("error_logs", 1), {
      now,
      runs: [],
      issues: [],
      events,
      services: [],
    });
    expect(verdict.firing).toBe(true);
  });

  it("fires when open issues meet the threshold", () => {
    const issues = [
      { status: "backlog" },
      { status: "done" },
    ] as Issue[];
    const verdict = evaluateRule(rule("open_issues", 1), {
      now,
      runs: [],
      issues,
      events: [],
      services: [],
    });
    expect(verdict.firing).toBe(true);
  });

  it("fires when a service error rate is high", () => {
    const services = [{ projectId: "p", errorRate: 0.04 }] as ServiceHealth[];
    const verdict = evaluateRule(rule("error_rate", 3), {
      now,
      runs: [],
      issues: [],
      events: [],
      services,
    });
    expect(verdict.firing).toBe(true);
  });
});

describe("alert delivery labels", () => {
  it("shows readable wording for stored delivery kinds and statuses", () => {
    expect(deliveryKindLabel("none")).toBe("No destination");
    expect(deliveryKindLabel("email")).toBe("Email");
    expect(deliveryKindLabel("slack")).toBe("Slack");
    expect(deliveryKindLabel("pagerduty")).toBe("PagerDuty");
    expect(deliveryStatusLabel("not_configured")).toBe("Not configured");
    expect(deliveryStatusLabel("recorded")).toBe("Recorded");
    expect(deliveryStatusLabel("sent")).toBe("Sent");
    expect(deliveryStatusLabel("failed")).toBe("Failed");
  });
});
