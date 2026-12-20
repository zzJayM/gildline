import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { signUp } from "../src/lib/accounts";
import { setFallbackActor } from "../src/lib/actor";
import { closeDb } from "../src/lib/db";
import {
  createIssue,
  getIssue,
  getProjectByKey,
  importPayload,
  listEvents,
  listIssues,
  ready,
  resetReadyForTests,
  resetSampleWorkshop,
} from "../src/lib/store";

afterEach(async () => {
  await closeDb();
  resetReadyForTests();
});

describe("workshop store", () => {
  it("seeds sample projects and issues", async () => {
    await ready();
    const project = await getProjectByKey("HARBOR");
    expect(project?.name).toBe("Harbor Checkout");
    const issues = await listIssues(project?.id);
    expect(issues.length).toBeGreaterThan(3);
  });

  it("keeps a newly created issue", async () => {
    await ready();
    const project = await getProjectByKey("NOTES");
    expect(project).toBeTruthy();
    const created = await createIssue({
      projectId: project!.id,
      title: "Keep the packing list with the note",
      body: "A crew asked for the packing list to stay attached.",
      status: "backlog",
      priority: "medium",
      assigneeId: null,
      labels: ["offline"],
    });
    const loaded = await getIssue("NOTES", created.number);
    expect(loaded?.title).toBe("Keep the packing list with the note");
  });

  it("imports an event into the log", async () => {
    await ready();
    await importPayload({
      events: [
        {
          project: "HARBOR",
          level: "error",
          message: "Imported timeout from the test",
          source: "test",
          recordedAt: new Date().toISOString(),
        },
      ],
      metrics: [],
      runs: [],
      deployments: [],
    });
    const events = await listEvents({ query: "Imported timeout from the test" });
    expect(events.length).toBeGreaterThan(0);
  });
});

describe("file persistence", () => {
  it("survives closing and reopening the local database", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "gildline-"));
    process.env.GILDLINE_PGLITE_MEMORY = "0";
    process.env.GILDLINE_DATA_DIR = dir;
    try {
      await closeDb();
      resetReadyForTests();
      const actor = await signUp({
        email: "persist@example.com",
        name: "Persist Owner",
        password: "password1",
      });
      setFallbackActor(actor);
      await resetSampleWorkshop();
      const project = await getProjectByKey("LEDGER");
      const created = await createIssue({
        projectId: project!.id,
        title: "Persist this ledger note",
        body: "This issue should still be here after a restart.",
        status: "in_progress",
        priority: "high",
        assigneeId: null,
        labels: [],
      });
      await closeDb();
      resetReadyForTests();
      const loaded = await getIssue("LEDGER", created.number);
      expect(loaded?.title).toBe("Persist this ledger note");
    } finally {
      await closeDb();
      resetReadyForTests();
      process.env.GILDLINE_PGLITE_MEMORY = "1";
      delete process.env.GILDLINE_DATA_DIR;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
