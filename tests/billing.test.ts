import { afterEach, describe, expect, it } from "vitest";
import {
  PAYPAL_CLIENT_ID_ENV,
  PAYPAL_PLAN_ENV,
  billingStatusFromStart,
  daysRemaining,
  paidPlanId,
  paypalCheckoutMessage,
  pricingPath,
  readPaypalConfig,
  signInPathForPlan,
  trialEndsAt,
} from "../src/lib/billing";
import { closeDb } from "../src/lib/db";
import {
  billingStatus,
  createAlertRule,
  createEnterpriseInquiry,
  createProject,
  importPayload,
  listEnterpriseInquiries,
  listEvents,
  ready,
  resetReadyForTests,
  setTrialStartedAtForTests,
} from "../src/lib/store";

afterEach(async () => {
  await closeDb();
  resetReadyForTests();
});

describe("trial and PayPal configuration", () => {
  it("counts seven days of trial access", () => {
    const started = new Date("2026-12-20T10:00:00.000Z");
    const ends = trialEndsAt(started);
    expect(ends.toISOString()).toBe("2026-12-27T10:00:00.000Z");
    expect(daysRemaining(ends, new Date("2026-12-20T10:00:00.000Z"))).toBe(7);
    expect(billingStatusFromStart(started.toISOString(), new Date("2026-12-26T11:00:00.000Z")).label).toBe(
      "Trial: 1 day remaining",
    );
    expect(billingStatusFromStart(started.toISOString(), new Date("2026-12-27T10:00:00.000Z")).plan).toBe("free");
  });

  it("keeps a chosen paid plan on the pricing page and through sign-in", () => {
    expect(paidPlanId("monthly")).toBe("monthly");
    expect(paidPlanId("annual")).toBe("annual");
    expect(paidPlanId("biennial")).toBe("biennial");
    expect(paidPlanId("enterprise")).toBeNull();
    expect(paidPlanId("https://example.com")).toBeNull();
    expect(pricingPath("annual")).toBe("/pricing?plan=annual");
    expect(signInPathForPlan("biennial")).toBe("/sign-in?next=%2Fpricing%3Fplan%3Dbiennial");
  });

  it("keeps PayPal checkout inactive until the client ID, secret, and plan IDs are set", () => {
    expect(PAYPAL_CLIENT_ID_ENV).toBe("GILDLINE_PAYPAL_CLIENT_ID");
    expect(PAYPAL_PLAN_ENV).toEqual({
      monthly: "GILDLINE_PAYPAL_PLAN_MONTHLY",
      annual: "GILDLINE_PAYPAL_PLAN_ANNUAL",
      biennial: "GILDLINE_PAYPAL_PLAN_BIENNIAL",
    });
    expect(readPaypalConfig({}).active).toBe(false);
    expect(
      readPaypalConfig({
        [PAYPAL_CLIENT_ID_ENV]: "public-client",
        [PAYPAL_PLAN_ENV.monthly]: "P-MONTHLY",
        [PAYPAL_PLAN_ENV.annual]: "P-ANNUAL",
        [PAYPAL_PLAN_ENV.biennial]: "P-TWOYEAR",
      }).active,
    ).toBe(false);
    expect(
      readPaypalConfig({
        [PAYPAL_CLIENT_ID_ENV]: "public-client",
        GILDLINE_PAYPAL_CLIENT_SECRET: "server-secret",
        [PAYPAL_PLAN_ENV.monthly]: "P-MONTHLY",
        [PAYPAL_PLAN_ENV.annual]: "P-ANNUAL",
        [PAYPAL_PLAN_ENV.biennial]: "P-TWOYEAR",
      }).active,
    ).toBe(true);
  });

  it("names the non-secret reason when PayPal checkout cannot be verified", () => {
    expect(paypalCheckoutMessage("plans_unverified", "NOT_AUTHORIZED")).toBe(
      "PayPal could not create or verify the subscription plans. PayPal returned NOT_AUTHORIZED.",
    );
    expect(paypalCheckoutMessage("plans_unverified", "catalog_unavailable")).toBe(
      "The workshop database could not store the PayPal plans.",
    );
    expect(paypalCheckoutMessage("plans_unverified", "PLAN_MISMATCH")).toBe(
      "PayPal returned a plan that does not match this Gildline price.",
    );
    expect(paypalCheckoutMessage("plans_unverified", "secret value")).toBe(
      "PayPal could not create or verify the subscription plans.",
    );
  });
});

describe("free plan limits", () => {
  it("starts a workshop on the trial", async () => {
    await ready();
    const status = await billingStatus();
    expect(status.plan).toBe("trial");
    expect(status.fullAccess).toBe(true);
    expect(status.daysRemaining).toBeGreaterThan(0);
  });

  it("limits projects, alert rules, imports, and old logs after the trial", async () => {
    await ready();
    await setTrialStartedAtForTests(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString());
    const status = await billingStatus();
    expect(status.plan).toBe("free");
    expect(status.fullAccess).toBe(false);

    await expect(
      createProject({ key: "ATLAS", name: "Atlas", summary: "A fourth project" }),
    ).rejects.toThrow(/free plan includes up to 3 projects/);

    await expect(
      createAlertRule({
        name: "Extra rule",
        kind: "failed_runs",
        projectId: null,
        threshold: 1,
        windowMinutes: 60,
      }),
    ).rejects.toThrow(/free plan includes up to 3 alert rules/);

    await expect(
      importPayload({
        events: Array.from({ length: 51 }, (_, index) => ({
          project: "HARBOR",
          level: "info" as const,
          message: `Bulk event ${index}`,
          source: "test",
          recordedAt: new Date().toISOString(),
        })),
        metrics: [],
        runs: [],
        deployments: [],
      }),
    ).rejects.toThrow(/up to 50 rows/);

    const events = await listEvents({ since: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) });
    expect(events.every((event) => Date.now() - new Date(event.recordedAt).getTime() <= 7 * 24 * 60 * 60 * 1000 + 1000)).toBe(
      true,
    );
  });

  it("saves an Enterprise inquiry in the workshop", async () => {
    await ready();
    await createEnterpriseInquiry({
      name: "Ada Voss",
      organization: "Marrow & Co.",
      replyAddress: "",
      message: "We want to talk about a larger workshop.",
    });
    const inquiries = await listEnterpriseInquiries();
    expect(inquiries[0]?.organization).toBe("Marrow & Co.");
  });
});
