import { TIME_RANGES, type TimeRange } from "./types";

export function parseRange(value: string | string[] | undefined): TimeRange {
  const raw = Array.isArray(value) ? value[0] : value;
  return TIME_RANGES.includes(raw as TimeRange) ? (raw as TimeRange) : "7d";
}

export function rangeStart(range: TimeRange, now = new Date()): Date {
  if (range === "1d") return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const start = startOfLocalDay(now);
  start.setDate(start.getDate() - (range === "7d" ? 6 : 29));
  return start;
}

export function bucketCount(range: TimeRange): number {
  if (range === "1d") return 12;
  if (range === "7d") return 7;
  return 15;
}

export function bucketLabels(range: TimeRange, now = new Date()): { start: Date; end: Date; label: string }[] {
  if (range === "1d") {
    const start = rangeStart(range, now);
    const span = (now.getTime() - start.getTime()) / 12;
    return Array.from({ length: 12 }, (_, index) => {
      const bucketStart = new Date(start.getTime() + span * index);
      const bucketEnd = index === 11 ? new Date(now.getTime() + 1) : new Date(start.getTime() + span * (index + 1));
      return {
        start: bucketStart,
        end: bucketEnd,
        label: bucketStart.toLocaleTimeString("en-US", { hour: "numeric", hour12: true }),
      };
    });
  }

  if (range === "7d") {
    const first = rangeStart(range, now);
    return Array.from({ length: 7 }, (_, index) => {
      const start = new Date(first);
      start.setDate(first.getDate() + index);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      return {
        start,
        end: index === 6 ? new Date(Math.max(end.getTime(), now.getTime() + 1)) : end,
        label: start.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      };
    });
  }

  const first = rangeStart(range, now);
  return Array.from({ length: 15 }, (_, index) => {
    const start = new Date(first);
    start.setDate(first.getDate() + index * 2);
    const end = new Date(start);
    end.setDate(start.getDate() + 2);
    return {
      start,
      end: index === 14 ? new Date(Math.max(end.getTime(), now.getTime() + 1)) : end,
      label: start.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    };
  });
}

export function inRange(iso: string, start: Date, end: Date): boolean {
  const time = new Date(iso).getTime();
  return time >= start.getTime() && time < end.getTime();
}

function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}
