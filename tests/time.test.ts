import { describe, expect, it } from "vitest";
import { bucketLabels, rangeStart } from "../src/lib/time";

describe("time ranges", () => {
  it("includes today in the last-week buckets", () => {
    const now = new Date(2026, 11, 20, 9, 40, 0);
    const buckets = bucketLabels("7d", now);
    expect(buckets).toHaveLength(7);
    expect(buckets[0]?.label).toBe("Dec 14");
    expect(buckets[6]?.label).toBe("Dec 20");
    expect(buckets[6]?.end.getTime()).toBeGreaterThan(now.getTime());
  });

  it("starts the last month on a local calendar day", () => {
    const now = new Date(2026, 11, 20, 9, 40, 0);
    const start = rangeStart("30d", now);
    expect(start.getHours()).toBe(0);
    expect(start.getDate()).toBe(21);
    expect(start.getMonth()).toBe(10);
  });
});
