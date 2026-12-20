import { describe, expect, it } from "vitest";
import { parseEventCsv, parseImportJson, parseImportText } from "../src/lib/import";

describe("import parsing", () => {
  it("reads a JSON packet with events, metrics, and runs", () => {
    const payload = parseImportJson({
      events: [{ project: "HARBOR", level: "error", message: "Card check timed out" }],
      metrics: [{ project: "LEDGER", name: "latency_ms", value: 210 }],
      runs: [{ project: "NOTES", status: "failed", durationMs: 12000 }],
    });
    expect(payload.events).toHaveLength(1);
    expect(payload.metrics[0]?.value).toBe(210);
    expect(payload.runs[0]?.status).toBe("failed");
  });

  it("reads event CSV", () => {
    const payload = parseEventCsv(
      "project,level,message,source\nHARBOR,warn,Tax lookup slowed,checkout-web\nLEDGER,error,Close missed window,ledger-api",
    );
    expect(payload.events).toHaveLength(2);
    expect(payload.events[1]?.level).toBe("error");
  });

  it("rejects an empty import", () => {
    expect(() => parseImportText("   ")).toThrow(/Paste JSON or CSV/);
  });
});
