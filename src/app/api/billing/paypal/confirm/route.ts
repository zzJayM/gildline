import { currentActor } from "@/lib/actor";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { readVerifiedSubscription, resolvePaypalCheckout, subscriptionGrantsAccess } from "@/lib/paypal";
import { recordVerifiedSubscription } from "@/lib/store";
import { InputError, requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const actor = await currentActor();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const planKey = requireEnum(body.planId, ["monthly", "annual", "biennial"] as const, "Plan");
    const subscriptionId = requireText(body.subscriptionId, "Subscription", 40);
    const checkout = await resolvePaypalCheckout();
    if (!checkout.active) throw new InputError("PayPal checkout is not active");
    const subscription = await readVerifiedSubscription(subscriptionId);
    if (!subscriptionGrantsAccess(subscription, actor.workspaceId, planKey, checkout.plans[planKey])) {
      throw new InputError("PayPal has not confirmed an active subscription for this workshop");
    }
    await recordVerifiedSubscription({
      workspaceId: actor.workspaceId,
      subscriptionId,
      planKey,
      status: subscription.status ?? "ACTIVE",
      paid: true,
    });
    return Response.json({ ok: true, status: "ACTIVE" });
  } catch (error) {
    return handleRouteError(error);
  }
}
