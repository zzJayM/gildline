import { planKeyForPaypalPlan, readVerifiedSubscription, resolvePaypalCheckout, subscriptionGrantsAccess, verifyPaypalWebhook } from "@/lib/paypal";
import { recordVerifiedSubscription } from "@/lib/store";

export async function POST(request: Request) {
  const raw = await request.text();
  let event: { resource?: { id?: string } };
  try {
    event = JSON.parse(raw) as { resource?: { id?: string } };
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (!(await verifyPaypalWebhook(request.headers, event))) {
    return Response.json({ error: "PayPal webhook could not be verified" }, { status: 400 });
  }
  const transmissionId = request.headers.get("paypal-transmission-id")?.trim() ?? "";
  if (!transmissionId) return Response.json({ error: "PayPal webhook could not be verified" }, { status: 400 });
  if (!(await rememberPaypalWebhook(transmissionId))) return Response.json({ ok: true });
  const subscriptionId = event.resource?.id ?? "";
  if (!subscriptionId) return Response.json({ ok: true });
  try {
    const checkout = await resolvePaypalCheckout();
    if (!checkout.active) return Response.json({ ok: true });
    const subscription = await readVerifiedSubscription(subscriptionId);
    const planKey = planKeyForPaypalPlan(subscription.plan_id ?? "", checkout.plans);
    const workspaceId = subscription.custom_id ?? "";
    if (!planKey || !workspaceId) return Response.json({ ok: true });
    const paid = subscriptionGrantsAccess(subscription, workspaceId, planKey, checkout.plans[planKey]);
    await recordVerifiedSubscription({
      workspaceId,
      subscriptionId,
      planKey,
      status: subscription.status ?? "INACTIVE",
      paid,
    });
  } catch {
    return Response.json({ ok: true });
  }
  return Response.json({ ok: true });
}

async function rememberPaypalWebhook(transmissionId: string): Promise<boolean> {
  const { sql } = await import("@/lib/db");
  const { ready } = await import("@/lib/store");
  await ready();
  const rows = await sql<{ transmission_id: string }>(
    `insert into paypal_webhook_events (transmission_id, received_at) values ($1, $2)
     on conflict (transmission_id) do nothing
     returning transmission_id`,
    [transmissionId, new Date().toISOString()],
  );
  return Boolean(rows[0]);
}
