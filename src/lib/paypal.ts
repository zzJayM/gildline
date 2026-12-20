import {
  PAID_PLANS,
  PAYPAL_CLIENT_ID_ENV,
  PAYPAL_PLAN_ENV,
  type PaidPlanId,
  type PaypalCheckoutConfig,
  type PaypalCheckoutReason,
} from "./billing";
import { sql } from "./db";
import { InputError } from "./validate";

const PLAN_RULES: Record<
  PaidPlanId,
  { name: string; price: string; unit: "MONTH" | "YEAR"; count: number; cycles: number; accessYears: number }
> = {
  monthly: { name: "Gildline Monthly", price: "6.99", unit: "MONTH", count: 1, cycles: 0, accessYears: 0 },
  annual: { name: "Gildline Annual", price: "65.88", unit: "YEAR", count: 1, cycles: 0, accessYears: 0 },
  // PayPal allows at most one year between subscription charges, so the 2-year plan is one payment of $119.76.
  biennial: { name: "Gildline 2 years", price: "119.76", unit: "YEAR", count: 1, cycles: 1, accessYears: 2 },
};

type PaypalPlan = {
  id?: string;
  status?: string;
  billing_cycles?: Array<{
    tenure_type?: string;
    total_cycles?: number | string;
    frequency?: { interval_unit?: string; interval_count?: number | string };
    pricing_scheme?: { fixed_price?: { value?: string; currency_code?: string } };
  }>;
};

export type PaypalSubscription = {
  id?: string;
  status?: string;
  plan_id?: string;
  custom_id?: string;
  start_time?: string;
  billing_info?: { last_payment?: { time?: string } };
};

const checkoutState = globalThis as unknown as {
  gildlinePaypalCheckout?: { key: string; at: number; value: PaypalCheckoutConfig };
  gildlinePaypalPlanLock?: Promise<void>;
};

export function paypalSandbox(): boolean {
  return process.env.GILDLINE_PAYPAL_ENV === "sandbox";
}

export function paypalApiBase(): string {
  const override = process.env.GILDLINE_PAYPAL_API_URL?.trim() ?? "";
  if (override) {
    const url = new URL(override);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
      throw new Error("The PayPal API override must be a local test address.");
    }
    return override.replace(/\/$/, "");
  }
  return paypalSandbox() ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
}

export function paypalCredentials(): { clientId: string; secret: string } | null {
  const clientId = process.env[PAYPAL_CLIENT_ID_ENV]?.trim() ?? "";
  const secret = process.env.GILDLINE_PAYPAL_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !secret) return null;
  return { clientId, secret };
}

export function resetPaypalCheckoutCacheForTests(): void {
  checkoutState.gildlinePaypalCheckout = undefined;
}

export async function resolvePaypalCheckout(): Promise<PaypalCheckoutConfig> {
  const credentials = paypalCredentials();
  if (!credentials) return emptyCheckout("credentials_missing");
  const key = checkoutCacheKey(credentials.clientId);
  const cached = checkoutState.gildlinePaypalCheckout;
  if (cached && cached.key === key && Date.now() - cached.at < 60_000) return cached.value;
  try {
    const plans = await ensurePlanIds();
    for (const plan of PAID_PLANS) {
      const remote = await paypalGet<PaypalPlan>(`/v1/billing/plans/${plans[plan.id]}`);
      if (!planMatches(remote, plan.id)) return rememberCheckout(key, emptyCheckout("plans_unverified", "PLAN_MISMATCH"));
    }
    return rememberCheckout(key, {
      active: true,
      clientId: credentials.clientId,
      sandbox: paypalSandbox(),
      plans,
      reason: "ready",
      detail: "",
    });
  } catch (error) {
    if (error instanceof PaypalRequestError && error.credentialsRejected) {
      return rememberCheckout(key, emptyCheckout("credentials_rejected"));
    }
    const detail = error instanceof CatalogError ? "catalog_unavailable" : error instanceof PaypalRequestError ? error.paypalName : "";
    return rememberCheckout(key, emptyCheckout("plans_unverified", detail));
  }
}

export async function readVerifiedSubscription(subscriptionId: string): Promise<PaypalSubscription> {
  if (!/^I-[A-Z0-9]+$/i.test(subscriptionId)) throw new InputError("That PayPal subscription id is not valid");
  return paypalGet<PaypalSubscription>(`/v1/billing/subscriptions/${subscriptionId}`);
}

export function subscriptionGrantsAccess(
  subscription: PaypalSubscription,
  workspaceId: string,
  planKey: PaidPlanId,
  expectedPlanId: string,
  now = new Date(),
): boolean {
  if (subscription.plan_id !== expectedPlanId || subscription.custom_id !== workspaceId) return false;
  if (!PAID_PLANS.some((plan) => plan.id === planKey)) return false;
  if (planKey !== "biennial") return subscription.status === "ACTIVE";
  if (subscription.status !== "ACTIVE" && subscription.status !== "EXPIRED") return false;
  if (subscription.status === "EXPIRED" && !subscription.billing_info?.last_payment?.time) return false;
  const started = Date.parse(subscription.start_time ?? "");
  if (!Number.isFinite(started)) return subscription.status === "ACTIVE";
  const ends = new Date(started);
  ends.setUTCFullYear(ends.getUTCFullYear() + PLAN_RULES.biennial.accessYears);
  return ends.getTime() > now.getTime();
}

export async function verifyPaypalWebhook(headers: Headers, event: unknown): Promise<boolean> {
  const webhookId = process.env.GILDLINE_PAYPAL_WEBHOOK_ID?.trim() ?? "";
  if (!webhookId || !paypalCredentials()) return false;
  const certUrl = headers.get("paypal-cert-url") ?? "";
  if (!allowedCertUrl(certUrl)) return false;
  const result = await paypalPost<{ verification_status?: string }>("/v1/notifications/verify-webhook-signature", {
    auth_algo: headers.get("paypal-auth-algo") ?? "",
    cert_url: certUrl,
    transmission_id: headers.get("paypal-transmission-id") ?? "",
    transmission_sig: headers.get("paypal-transmission-sig") ?? "",
    transmission_time: headers.get("paypal-transmission-time") ?? "",
    webhook_id: webhookId,
    webhook_event: event,
  });
  return result.verification_status === "SUCCESS";
}

export function planKeyForPaypalPlan(planId: string, plans: Record<PaidPlanId, string>): PaidPlanId | null {
  const match = PAID_PLANS.find((plan) => plans[plan.id] === planId);
  return match?.id ?? null;
}

function emptyCheckout(reason: PaypalCheckoutReason, detail = ""): PaypalCheckoutConfig {
  return {
    active: false,
    clientId: "",
    sandbox: paypalSandbox(),
    plans: { monthly: "", annual: "", biennial: "" },
    reason,
    detail,
  };
}

class PaypalRequestError extends Error {
  credentialsRejected: boolean;
  paypalName: string;
  constructor(message: string, credentialsRejected = false, paypalName = "") {
    super(message);
    this.credentialsRejected = credentialsRejected;
    this.paypalName = paypalName;
  }
}

class CatalogError extends Error {}

function rememberCheckout(key: string, value: PaypalCheckoutConfig): PaypalCheckoutConfig {
  checkoutState.gildlinePaypalCheckout = { key, at: Date.now(), value };
  return value;
}

function checkoutCacheKey(clientId: string): string {
  return [
    clientId,
    process.env.GILDLINE_PAYPAL_CLIENT_SECRET ? "secret" : "",
    process.env[PAYPAL_PLAN_ENV.monthly] ?? "",
    process.env[PAYPAL_PLAN_ENV.annual] ?? "",
    process.env[PAYPAL_PLAN_ENV.biennial] ?? "",
    process.env.GILDLINE_PAYPAL_ENV ?? "",
    process.env.GILDLINE_PAYPAL_API_URL ?? "",
  ].join("|");
}

async function ensurePlanIds(): Promise<Record<PaidPlanId, string>> {
  return withPlanLock(async () => {
    const fromEnv = {
      monthly: process.env[PAYPAL_PLAN_ENV.monthly]?.trim() ?? "",
      annual: process.env[PAYPAL_PLAN_ENV.annual]?.trim() ?? "",
      biennial: process.env[PAYPAL_PLAN_ENV.biennial]?.trim() ?? "",
    };
    if (fromEnv.monthly && fromEnv.annual && fromEnv.biennial) return fromEnv;

    const stored = await sql<{ plan_key: PaidPlanId; paypal_plan_id: string }>(
      "select plan_key, paypal_plan_id from paypal_catalog",
    ).catch(() => {
      throw new CatalogError("The PayPal plan catalog is unavailable");
    });
    const plans = { ...fromEnv };
    for (const row of stored) {
      if (!plans[row.plan_key]) plans[row.plan_key] = row.paypal_plan_id;
    }
    if (plans.monthly && plans.annual && plans.biennial) return plans;

    const product = await paypalPost<{ id?: string }>("/v1/catalogs/products", {
      name: "Gildline",
      type: "SERVICE",
      category: "SOFTWARE",
    });
    if (!product.id) throw new Error("PayPal did not return a product id");
    for (const plan of PAID_PLANS) {
      if (plans[plan.id]) continue;
      const created = await paypalPost<{ id?: string; status?: string }>("/v1/billing/plans", planBody(product.id, plan.id));
      if (!created.id) throw new PaypalRequestError("PayPal did not return a plan id");
      await activatePlan(created.id, created.status);
      await sql(
        `insert into paypal_catalog (plan_key, paypal_plan_id, updated_at) values ($1,$2,$3)
         on conflict (plan_key) do update set paypal_plan_id = excluded.paypal_plan_id, updated_at = excluded.updated_at`,
        [plan.id, created.id, new Date().toISOString()],
      ).catch(() => {
        throw new CatalogError("The PayPal plan catalog is unavailable");
      });
      plans[plan.id] = created.id;
    }
    return plans;
  });
}

async function withPlanLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = checkoutState.gildlinePaypalPlanLock ?? Promise.resolve();
  checkoutState.gildlinePaypalPlanLock = previous.then(() => next);
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

function planBody(productId: string, planKey: PaidPlanId) {
  const rule = PLAN_RULES[planKey];
  return {
    product_id: productId,
    name: rule.name,
    status: "CREATED",
    billing_cycles: [
      {
        frequency: { interval_unit: rule.unit, interval_count: rule.count },
        tenure_type: "REGULAR",
        sequence: 1,
        total_cycles: rule.cycles,
        pricing_scheme: { fixed_price: { value: rule.price, currency_code: "USD" } },
      },
    ],
    payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 1 },
  };
}

function planMatches(plan: PaypalPlan, planKey: PaidPlanId): boolean {
  const rule = PLAN_RULES[planKey];
  const cyclesOnPlan = plan.billing_cycles ?? [];
  const cycle = cyclesOnPlan.find((item) => item.tenure_type === "REGULAR") ?? (cyclesOnPlan.length === 1 ? cyclesOnPlan[0] : undefined);
  const price = Number(cycle?.pricing_scheme?.fixed_price?.value ?? "");
  const cycles = cycle?.total_cycles == null ? (rule.cycles === 0 ? 0 : 1) : Number(cycle.total_cycles);
  return (
    plan.status === "ACTIVE" &&
    cycle?.frequency?.interval_unit === rule.unit &&
    Number(cycle.frequency.interval_count) === rule.count &&
    cycles === rule.cycles &&
    cycle.pricing_scheme?.fixed_price?.currency_code === "USD" &&
    Number.isFinite(price) &&
    price.toFixed(2) === rule.price
  );
}

function allowedCertUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "api.paypal.com" || url.hostname === "api.sandbox.paypal.com");
  } catch {
    return false;
  }
}

async function activatePlan(planId: string, status?: string): Promise<void> {
  if (status === "ACTIVE") return;
  try {
    await paypalPost(`/v1/billing/plans/${planId}/activate`, {});
  } catch (error) {
    const remote = await paypalGet<PaypalPlan>(`/v1/billing/plans/${planId}`);
    if (remote.status !== "ACTIVE") throw error;
  }
}

async function paypalGet<T>(path: string): Promise<T> {
  const response = await fetch(`${paypalApiBase()}${path}`, {
    headers: { authorization: `Bearer ${await accessToken()}`, accept: "application/json" },
  });
  if (!response.ok) throw await paypalFailure(response, "PayPal could not be reached");
  return (await response.json()) as T;
}

async function paypalPost<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${paypalApiBase()}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${await accessToken()}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await paypalFailure(response, "PayPal rejected the request");
  if (response.status === 204) return {} as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

async function paypalFailure(response: Response, fallback: string): Promise<PaypalRequestError> {
  return new PaypalRequestError(fallback, false, await paypalErrorName(response));
}

async function paypalErrorName(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { name?: string; error?: string };
    const name = (body.name || body.error || "").trim();
    return /^[A-Z0-9_]{3,40}$/.test(name) ? name : "";
  } catch {
    return "";
  }
}

async function accessToken(): Promise<string> {
  const credentials = paypalCredentials();
  if (!credentials) throw new PaypalRequestError("PayPal credentials are not configured", true);
  const response = await fetch(`${paypalApiBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (response.status === 401 || response.status === 403) {
    throw new PaypalRequestError("PayPal credentials were rejected", true);
  }
  if (!response.ok) throw new PaypalRequestError("PayPal could not be reached");
  const body = (await response.json()) as { access_token?: string };
  if (!body.access_token) throw new PaypalRequestError("PayPal did not return an access token");
  return body.access_token;
}
