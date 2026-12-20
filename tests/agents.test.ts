import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { signUp } from "../src/lib/accounts";
import { setFallbackActor } from "../src/lib/actor";
import { askWorkshopAgent, redactWorkshopText, resetAgentLimitsForTests } from "../src/lib/agents";
import { closeDb } from "../src/lib/db";
import { createEvent, listRuns, resetReadyForTests } from "../src/lib/store";
import { getProjectByKey } from "../src/lib/store";

const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  resetAgentLimitsForTests();
  delete process.env.GILDLINE_AI_API_KEY;
  delete process.env.GILDLINE_AI_API_URL;
  delete process.env.GILDLINE_AI_MODEL;
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await closeDb();
  resetReadyForTests();
});

describe("workshop agents", () => {
  it("does not invent an answer when no model key is set", async () => {
    const result = await askWorkshopAgent({
      kind: "observe",
      targetId: "",
      question: "What is failing?",
    });
    expect(result.available).toBe(false);
    expect(result.generatedByAi).toBe(false);
    expect(result.answer).toContain("did not generate an answer");
  });

  it("redacts secret-looking workshop text before it can be sent", () => {
    expect(redactWorkshopText("token=super-secret-value")).toContain("[redacted]");
    expect(redactWorkshopText("token=super-secret-value")).not.toContain("super-secret-value");
  });

  it("answers from a real model response and keeps another workshop's build out of reach", async () => {
    const model = await startModelMock();
    process.env.GILDLINE_AI_API_KEY = "test-model-key";
    process.env.GILDLINE_AI_API_URL = model.url;
    const project = await getProjectByKey("HARBOR");
    await createEvent({
      projectId: project?.id ?? null,
      serviceId: null,
      level: "error",
      message: "Checkout failed token=super-secret-value",
      source: "test",
      recordedAt: new Date().toISOString(),
    });

    const result = await askWorkshopAgent({
      kind: "observe",
      targetId: "",
      question: "Why did checkout fail?",
    });
    expect(result.available).toBe(true);
    expect(result.generatedByAi).toBe(true);
    expect(result.answer).toBe("The checkout log shows a failed payment check.");
    expect(model.prompts[0]).toContain("Checkout failed");
    expect(model.prompts[0]).not.toContain("super-secret-value");
    expect(model.authorization).toBe("Bearer test-model-key");

    const runs = await listRuns();
    const foreign = await signUp({
      email: `other-${crypto.randomUUID()}@example.com`,
      name: "Other Owner",
      password: "password1",
    });
    setFallbackActor(foreign);
    await expect(
      askWorkshopAgent({
        kind: "build",
        targetId: runs[0]?.id ?? "missing",
        question: "Why did this build fail?",
      }),
    ).rejects.toThrow(/not found|No build/);
  });
});

async function startModelMock(): Promise<{ url: string; prompts: string[]; authorization: string }> {
  const state = { url: "", prompts: [] as string[], authorization: "" };
  const server = createServer(async (request, response) => {
    state.authorization = String(request.headers.authorization ?? "");
    const body = (await readBody(request)) as { messages?: Array<{ content?: string }> };
    state.prompts.push(body.messages?.map((message) => message.content ?? "").join("\n") ?? "");
    json(response, { choices: [{ message: { content: "The checkout log shows a failed payment check." } }] });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Model mock did not start");
  state.url = `http://127.0.0.1:${address.port}`;
  return state;
}

function json(response: ServerResponse, body: unknown): void {
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
}
