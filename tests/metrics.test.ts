import { describe, expect, it } from "vitest";
import { median, seriesFromBuckets, successRate } from "../src/lib/metrics";
import type { PipelineRun } from "../src/lib/types";

function run(status: PipelineRun["status"], startedAt: string, durationMs = 1000): PipelineRun {
  return {
    id: startedAt,
    projectId: "p",
    projectKey: "HARBOR",
    projectName: "Harbor",
    name: "verify",
    status,
    startedAt,
    durationMs,
    ref: "main",
    commitLabel: "abc",
    triggeredBy: "test",
    logText: "",
    executed: false,
    repositoryId: null,
  };
}

describe("delivery metrics", () => {
  it("computes success rate from finished runs only", () => {
    const rate = successRate([
      run("passed", "2026-12-19T10:00:00.000Z"),
      run("failed", "2026-12-19T11:00:00.000Z"),
      run("running", "2026-12-19T12:00:00.000Z"),
    ]);
    expect(rate).toBe(0.5);
  });

  it("returns the median duration", () => {
    expect(median([10, 30, 20])).toBe(20);
    expect(median([10, 20, 30, 40])).toBe(25);
  });

  it("buckets a success series", () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const series = seriesFromBuckets(
      "1d",
      [
        { at: "2026-12-20T11:30:00.000Z", value: 1 },
        { at: "2026-12-20T11:40:00.000Z", value: 0 },
      ],
      "rate",
      now,
    );
    expect(series).toHaveLength(12);
    expect(series.some((point) => point.value === 50)).toBe(true);
  });
});
