import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb } from "../src/lib/db";
import {
  readVerifiedSubscription,
  resetPaypalCheckoutCacheForTests,
  resolvePaypalCheckout,
  subscriptionGrantsAccess,
} from "../src/lib/paypal";
import { billingStatus, ready, recordVerifiedSubscription, resetReadyForTests } from "../src/lib/store";
import { currentWorkspaceId } from "../src/lib/actor";

type PlanRecord = {
  id: string;
  status: string;
  billing_cycles: Array<{
    tenure_type: string;
    total_cycles: number;
    frequency: { interval_unit: string; interval_count: number };
    pricing_scheme: { fixed_price: { value: string; currency_code: string } };
  }>;
};

const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  resetPaypalCheckoutCacheForTests();
  delete process.env.GILDLINE_PAYPAL_CLIENT_ID;
  delete process.env.GILDLINE_PAYPAL_CLIENT_SECRET;
  delete process.env.GILDLINE_PAYPAL_PLAN_MONTHLY;
  delete process.env.GILDLINE_PAYPAL_PLAN_ANNUAL;
  delete process.env.GILDLINE_PAYPAL_PLAN_BIENNIAL;
  delete process.env.GILDLINE_PAYPAL_API_URL;
  delete process.env.GILDLINE_PAYPAL_ENV;
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await closeDb();
  resetReadyForTests();
});

describe("PayPal server verification", () => {
  it("does not grant paid access for a browser claim, the wrong workshop, or an inactive subscription", () => {
    const active = {
      id: "I-ACTIVE",
      status: "ACTIVE",
      plan_id: "P-MONTHLY",
      custom_id: "workshop-a",
    };
    expect(subscriptionGrantsAccess(active, "workshop-a", "monthly", "P-MONTHLY")).toBe(true);
    expect(subscriptionGrantsAccess(active, "workshop-b", "monthly", "P-MONTHLY")).toBe(false);
    expect(subscriptionGrantsAccess({ ...active, status: "APPROVAL_PENDING" }, "workshop-a", "monthly", "P-MONTHLY")).toBe(
      false,
    );
    expect(subscriptionGrantsAccess({ ...active, plan_id: "P-ANNUAL" }, "workshop-a", "monthly", "P-MONTHLY")).toBe(false);
  });

  it("keeps the 2-year plan open for two years after a verified single payment", () => {
    const started = "2026-12-20T00:00:00.000Z";
    const paid = {
      id: "I-TWOYEAR",
      status: "EXPIRED",
      plan_id: "P-TWOYEAR",
      custom_id: "workshop-a",
      start_time: started,
      billing_info: { last_payment: { time: started } },
    };
    expect(subscriptionGrantsAccess(paid, "workshop-a", "biennial", "P-TWOYEAR", new Date("2027-12-20T00:00:00.000Z"))).toBe(
      true,
    );
    expect(subscriptionGrantsAccess(paid, "workshop-a", "biennial", "P-TWOYEAR", new Date("2028-12-21T00:00:00.000Z"))).toBe(
      false,
    );
    expect(
      subscriptionGrantsAccess({ ...paid, billing_info: {} }, "workshop-a", "biennial", "P-TWOYEAR", new Date("2027-01-01")),
    ).toBe(false);
  });

  it("keeps checkout inactive without the client secret", async () => {
    process.env.GILDLINE_PAYPAL_CLIENT_ID = "public-client";
    process.env.GILDLINE_PAYPAL_PLAN_MONTHLY = "P-MONTHLY";
    process.env.GILDLINE_PAYPAL_PLAN_ANNUAL = "P-ANNUAL";
    process.env.GILDLINE_PAYPAL_PLAN_BIENNIAL = "P-TWOYEAR";
    const checkout = await resolvePaypalCheckout();
    expect(checkout.active).toBe(false);
    expect(checkout.reason).toBe("credentials_missing");
  });

  it("keeps checkout inactive when PayPal rejects the saved credentials", async () => {
    const paypal = await startPaypalMock({ rejectCredentials: true });
    process.env.GILDLINE_PAYPAL_API_URL = paypal.url;
    process.env.GILDLINE_PAYPAL_CLIENT_ID = "public-client";
    process.env.GILDLINE_PAYPAL_CLIENT_SECRET = "server-secret";
    const checkout = await resolvePaypalCheckout();
    expect(checkout.active).toBe(false);
    expect(checkout.reason).toBe("credentials_rejected");
    expect(checkout.clientId).toBe("");
  });

  it("activates checkout when PayPal creates a plan that is already active", async () => {
    const paypal = await startPaypalMock({ createActive: true, stringNumbers: true });
    process.env.GILDLINE_PAYPAL_API_URL = paypal.url;
    process.env.GILDLINE_PAYPAL_CLIENT_ID = "public-client";
    process.env.GILDLINE_PAYPAL_CLIENT_SECRET = "server-secret";
    await ready();
    const checkout = await resolvePaypalCheckout();
    expect(checkout.active).toBe(true);
    expect(checkout.reason).toBe("ready");
    expect(checkout.detail).toBe("");
  });

  it("creates the three plans and grants paid access only after PayPal confirms the subscription", async () => {
    const paypal = await startPaypalMock();
    process.env.GILDLINE_PAYPAL_API_URL = paypal.url;
    process.env.GILDLINE_PAYPAL_CLIENT_ID = "public-client";
    process.env.GILDLINE_PAYPAL_CLIENT_SECRET = "server-secret";
    await ready();
    const workspaceId = await currentWorkspaceId();

    const checkout = await resolvePaypalCheckout();
    expect(checkout.active).toBe(true);
    expect(checkout.reason).toBe("ready");
    expect(paypal.created.map((plan) => plan.price)).toEqual(["6.99", "65.88", "119.76"]);
    expect(paypal.created.map((plan) => `${plan.unit}:${plan.count}:${plan.cycles}`)).toEqual([
      "MONTH:1:0",
      "YEAR:1:0",
      "YEAR:1:1",
    ]);

    const before = await billingStatus();
    expect(before.plan).toBe("trial");

    paypal.subscriptions.set("I-OTHER", {
      id: "I-OTHER",
      status: "ACTIVE",
      plan_id: checkout.plans.monthly,
      custom_id: "someone-else",
    });
    const foreign = await readVerifiedSubscription("I-OTHER");
    expect(subscriptionGrantsAccess(foreign, workspaceId, "monthly", checkout.plans.monthly)).toBe(false);

    paypal.subscriptions.set("I-MINE", {
      id: "I-MINE",
      status: "ACTIVE",
      plan_id: checkout.plans.monthly,
      custom_id: workspaceId,
    });
    const mine = await readVerifiedSubscription("I-MINE");
    expect(subscriptionGrantsAccess(mine, workspaceId, "monthly", checkout.plans.monthly)).toBe(true);
    await recordVerifiedSubscription({
      workspaceId,
      subscriptionId: "I-MINE",
      planKey: "monthly",
      status: "ACTIVE",
      paid: true,
    });
    const paid = await billingStatus();
    expect(paid.plan).toBe("paid");
    expect(paid.fullAccess).toBe(true);
    expect(paid.label).toBe("Paid plan");
  });
});

async function startPaypalMock(options?: {
  rejectCredentials?: boolean;
  createActive?: boolean;
  stringNumbers?: boolean;
}): Promise<{
  url: string;
  created: Array<{ price: string; unit: string; count: number; cycles: number }>;
  subscriptions: Map<string, { id: string; status: string; plan_id: string; custom_id: string }>;
}> {
  const plans = new Map<string, PlanRecord>();
  const created: Array<{ price: string; unit: string; count: number; cycles: number }> = [];
  const subscriptions = new Map<string, { id: string; status: string; plan_id: string; custom_id: string }>();
  let planCount = 0;

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "POST" && url.pathname === "/v1/oauth2/token") {
      if (options?.rejectCredentials) {
        response.statusCode = 401;
        response.end();
        return;
      }
      return json(response, { access_token: "test-token" });
    }
    if (request.method === "POST" && url.pathname === "/v1/catalogs/products") {
      return json(response, { id: "PROD-GILDLINE" });
    }
    if (request.method === "POST" && url.pathname === "/v1/billing/plans") {
      const body = (await readBody(request)) as {
        billing_cycles: PlanRecord["billing_cycles"];
      };
      planCount += 1;
      const id = `P-PLAN${planCount}`;
      const cycle = body.billing_cycles[0];
      const status = options?.createActive || (body as { status?: string }).status === "ACTIVE" ? "ACTIVE" : "CREATED";
      const billingCycles = options?.stringNumbers
        ? body.billing_cycles.map((cycle) => ({
            ...cycle,
            total_cycles: String(cycle.total_cycles),
            frequency: { ...cycle.frequency, interval_count: String(cycle.frequency.interval_count) },
          }))
        : body.billing_cycles;
      plans.set(id, { id, status, billing_cycles: billingCycles as PlanRecord["billing_cycles"] });
      created.push({
        price: cycle.pricing_scheme.fixed_price.value,
        unit: cycle.frequency.interval_unit,
        count: cycle.frequency.interval_count,
        cycles: cycle.total_cycles,
      });
      return json(response, { id, status });
    }
    const activate = url.pathname.match(/^\/v1\/billing\/plans\/([^/]+)\/activate$/);
    if (request.method === "POST" && activate) {
      const plan = plans.get(activate[1] ?? "");
      if (plan?.status === "ACTIVE") {
        response.statusCode = 422;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ name: "UNPROCESSABLE_ENTITY" }));
        return;
      }
      if (plan) plan.status = "ACTIVE";
      response.statusCode = 204;
      response.end();
      return;
    }
    const planMatch = url.pathname.match(/^\/v1\/billing\/plans\/([^/]+)$/);
    if (request.method === "GET" && planMatch) {
      const plan = plans.get(planMatch[1] ?? "");
      if (!plan) {
        response.statusCode = 404;
        response.end();
        return;
      }
      return json(response, plan);
    }
    const subscriptionMatch = url.pathname.match(/^\/v1\/billing\/subscriptions\/([^/]+)$/);
    if (request.method === "GET" && subscriptionMatch) {
      const subscription = subscriptions.get(subscriptionMatch[1] ?? "");
      if (!subscription) {
        response.statusCode = 404;
        response.end();
        return;
      }
      return json(response, subscription);
    }
    response.statusCode = 404;
    response.end();
  });

  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("PayPal mock did not start");
  return { url: `http://127.0.0.1:${address.port}`, created, subscriptions };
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
