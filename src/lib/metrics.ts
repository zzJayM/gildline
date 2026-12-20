import { bucketLabels, inRange } from "./time";
import type { PipelineRun, SeriesPoint, TimeRange } from "./types";

export function successRate(runs: PipelineRun[]): number | null {
  const finished = runs.filter((run) => run.status === "passed" || run.status === "failed");
  if (finished.length === 0) return null;
  return finished.filter((run) => run.status === "passed").length / finished.length;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  return sorted[mid];
}

export function seriesFromBuckets(
  range: TimeRange,
  stamps: { at: string; value: number }[],
  mode: "sum" | "avg" | "rate",
  now = new Date(),
): SeriesPoint[] {
  return bucketLabels(range, now).map((bucket) => {
    const values = stamps.filter((stamp) => inRange(stamp.at, bucket.start, bucket.end)).map((stamp) => stamp.value);
    if (values.length === 0) return { label: bucket.label, value: 0 };
    if (mode === "sum") return { label: bucket.label, value: values.reduce((sum, value) => sum + value, 0) };
    if (mode === "avg") {
      return { label: bucket.label, value: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) };
    }
    const passed = values.filter((value) => value === 1).length;
    return { label: bucket.label, value: Math.round((passed / values.length) * 100) };
  });
}

export function runSuccessStamps(runs: PipelineRun[]): { at: string; value: number }[] {
  return runs
    .filter((run) => run.status === "passed" || run.status === "failed")
    .map((run) => ({ at: run.startedAt, value: run.status === "passed" ? 1 : 0 }));
}
