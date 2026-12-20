export const TRIAL_DAYS = 7;

export const FREE_LIMITS = {
  projects: 3,
  alertRules: 3,
  logDays: 7,
  importRows: 50,
} as const;

export const PAID_PLANS = [
  {
    id: "monthly",
    name: "Monthly",
    price: "$6.99",
    cadence: "a month",
    billed: "Billed monthly",
    monthlyEquivalent: "$6.99 a month",
  },
  {
    id: "annual",
    name: "Annual",
    price: "$65.88",
    cadence: "billed once a year",
    billed: "$65.88 billed once a year",
    monthlyEquivalent: "$5.49 a month",
  },
  {
    id: "biennial",
    name: "2 years",
    price: "$119.76",
    cadence: "paid all at once",
    billed: "$119.76 paid all at once",
    monthlyEquivalent: "$4.99 a month",
  },
] as const;

export type PaidPlanId = (typeof PAID_PLANS)[number]["id"];

export function paidPlanId(value: string | null | undefined): PaidPlanId | null {
  if (value === "monthly" || value === "annual" || value === "biennial") return value;
  return null;
}

export function pricingPath(plan?: PaidPlanId | null): string {
  return plan ? `/pricing?plan=${plan}` : "/pricing";
}

export function signInPathForPlan(plan: PaidPlanId): string {
  return `/sign-in?next=${encodeURIComponent(pricingPath(plan))}`;
}

/** Public PayPal checkout identifiers. These are not secrets. */
export const PAYPAL_CLIENT_ID_ENV = "GILDLINE_PAYPAL_CLIENT_ID";

/** PayPal subscription plan IDs for the three paid plans. */
export const PAYPAL_PLAN_ENV: Record<PaidPlanId, string> = {
  monthly: "GILDLINE_PAYPAL_PLAN_MONTHLY",
  annual: "GILDLINE_PAYPAL_PLAN_ANNUAL",
  biennial: "GILDLINE_PAYPAL_PLAN_BIENNIAL",
};

export type BillingStatus = {
  plan: "trial" | "free" | "paid";
  fullAccess: boolean;
  trialStartedAt: string;
  trialEndsAt: string;
  daysRemaining: number;
  label: string;
};

export type PaypalCheckoutReason = "ready" | "credentials_missing" | "credentials_rejected" | "plans_unverified";

export type PaypalCheckoutConfig = {
  active: boolean;
  clientId: string;
  sandbox: boolean;
  plans: Record<PaidPlanId, string>;
  reason: PaypalCheckoutReason;
  detail: string;
};

export function paypalCheckoutMessage(reason: PaypalCheckoutReason, detail = ""): string {
  if (reason === "credentials_rejected") return "PayPal did not accept the saved credentials.";
  if (reason === "plans_unverified") {
    if (detail === "catalog_unavailable") return "The workshop database could not store the PayPal plans.";
    if (detail === "PLAN_MISMATCH") return "PayPal returned a plan that does not match this Gildline price.";
    if (/^[A-Z0-9_]{3,40}$/.test(detail)) {
      return `PayPal could not create or verify the subscription plans. PayPal returned ${detail}.`;
    }
    return "PayPal could not create or verify the subscription plans.";
  }
  return "PayPal subscription checkout is not configured for this plan.";
}

export function trialEndsAt(startedAt: Date): Date {
  return new Date(startedAt.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

export function daysRemaining(endsAt: Date, now = new Date()): number {
  const remaining = endsAt.getTime() - now.getTime();
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / (24 * 60 * 60 * 1000));
}

export function billingStatusFromStart(trialStartedAt: string, now = new Date(), paid = false): BillingStatus {
  if (paid) {
    const started = new Date(trialStartedAt);
    const ends = trialEndsAt(started);
    return {
      plan: "paid",
      fullAccess: true,
      trialStartedAt: started.toISOString(),
      trialEndsAt: ends.toISOString(),
      daysRemaining: daysRemaining(ends, now),
      label: "Paid plan",
    };
  }
  const started = new Date(trialStartedAt);
  const ends = trialEndsAt(started);
  const remaining = daysRemaining(ends, now);
  const fullAccess = remaining > 0;
  return {
    plan: fullAccess ? "trial" : "free",
    fullAccess,
    trialStartedAt: started.toISOString(),
    trialEndsAt: ends.toISOString(),
    daysRemaining: remaining,
    label: fullAccess
      ? remaining === 1
        ? "Trial: 1 day remaining"
        : `Trial: ${remaining} days remaining`
      : "Free plan",
  };
}

export function readPaypalConfig(
  env: Record<string, string | undefined> = process.env,
): PaypalCheckoutConfig {
  const clientId = env[PAYPAL_CLIENT_ID_ENV]?.trim() ?? "";
  const secret = env.GILDLINE_PAYPAL_CLIENT_SECRET?.trim() ?? "";
  const plans = {
    monthly: env[PAYPAL_PLAN_ENV.monthly]?.trim() ?? "",
    annual: env[PAYPAL_PLAN_ENV.annual]?.trim() ?? "",
    biennial: env[PAYPAL_PLAN_ENV.biennial]?.trim() ?? "",
  };
  const active = Boolean(clientId && secret && plans.monthly && plans.annual && plans.biennial);
  return {
    active,
    clientId: active ? clientId : "",
    sandbox: env.GILDLINE_PAYPAL_ENV === "sandbox",
    plans,
    reason: active ? "ready" : "credentials_missing",
    detail: "",
  };
}

export function clampRangeForAccess(range: "1d" | "7d" | "30d", fullAccess: boolean): "1d" | "7d" | "30d" {
  if (!fullAccess && range === "30d") return "7d";
  return range;
}

export function freeLogCutoff(now = new Date()): Date {
  return new Date(now.getTime() - FREE_LIMITS.logDays * 24 * 60 * 60 * 1000);
}
