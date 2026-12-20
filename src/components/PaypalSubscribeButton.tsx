"use client";

import { useEffect, useId, useState } from "react";
import { paypalCheckoutMessage, signInPathForPlan, type PaidPlanId, type PaypalCheckoutReason } from "@/lib/billing";

let paypalSdkPromise: Promise<void> | null = null;
let paypalSdkClientId = "";

declare global {
  interface Window {
    paypal?: {
      Buttons: (options: {
        createSubscription: (
          data: unknown,
          actions: { subscription: { create: (input: { plan_id: string; custom_id: string }) => Promise<string> } },
        ) => Promise<string>;
        onApprove: (data: { subscriptionID?: string }) => void;
      }) => { render: (selector: string) => Promise<void> };
    };
  }
}

export function PaypalSubscribeButton({
  planId,
  paypalPlanId,
  clientId,
  workspaceId,
  active,
  signedIn,
  sandbox,
  reason,
  detail,
}: {
  planId: PaidPlanId;
  paypalPlanId: string;
  clientId: string;
  workspaceId: string;
  active: boolean;
  signedIn: boolean;
  sandbox: boolean;
  reason: PaypalCheckoutReason;
  detail: string;
}) {
  const reactId = useId().replaceAll(":", "");
  const containerId = `paypal-${planId}-${reactId}`;
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!active || !signedIn || !clientId || !paypalPlanId || !workspaceId) return;
    let cancelled = false;

    async function renderButtons() {
      await loadPaypalSdk(clientId, sandbox);
      if (cancelled || !window.paypal) return;
      await window.paypal
        .Buttons({
          createSubscription: (_data, actions) =>
            actions.subscription.create({ plan_id: paypalPlanId, custom_id: workspaceId }),
          onApprove: (data) => {
            void confirmSubscription(planId, data.subscriptionID ?? "", setMessage);
          },
        })
        .render(`#${containerId}`);
    }

    void renderButtons().catch(() => {
      if (!cancelled) setMessage("PayPal checkout could not be loaded. Payments are not active yet.");
    });

    return () => {
      cancelled = true;
    };
  }, [active, clientId, containerId, paypalPlanId, planId, sandbox, signedIn, workspaceId]);

  if (!active) {
    return (
      <div className="stack">
        <button className="btn inactive" type="button" disabled>
          Payments are not active yet
        </button>
        <p className="muted">{paypalCheckoutMessage(reason, detail)}</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <a className="btn" href={signInPathForPlan(planId)}>
        Sign in to subscribe
      </a>
    );
  }

  return (
    <div className="stack">
      <div id={containerId} />
      {message ? <p className="muted">{message}</p> : null}
    </div>
  );
}

async function confirmSubscription(planId: PaidPlanId, subscriptionId: string, setMessage: (message: string) => void) {
  if (!subscriptionId) {
    setMessage("PayPal did not return a subscription. Paid access was not changed.");
    return;
  }
  const response = await fetch("/api/billing/paypal/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ planId, subscriptionId }),
  });
  const body = (await response.json()) as { error?: string };
  if (!response.ok) {
    setMessage(body.error || "PayPal has not confirmed this subscription. Paid access was not changed.");
    return;
  }
  setMessage("PayPal confirmed the subscription. Paid access is on for this workshop.");
}

function loadPaypalSdk(clientId: string, sandbox: boolean): Promise<void> {
  if (paypalSdkPromise && paypalSdkClientId === clientId) return paypalSdkPromise;
  paypalSdkClientId = clientId;
  paypalSdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const host = sandbox ? "https://www.sandbox.paypal.com" : "https://www.paypal.com";
    script.src = `${host}/sdk/js?client-id=${encodeURIComponent(clientId)}&vault=true&intent=subscription`;
    script.async = true;
    script.dataset.gildlinePaypal = "true";
    script.onload = () => resolve();
    script.onerror = () => {
      paypalSdkPromise = null;
      reject(new Error("PayPal SDK failed"));
    };
    document.body.appendChild(script);
  });
  return paypalSdkPromise;
}
