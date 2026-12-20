import { EnterpriseForm } from "@/components/EnterpriseForm";
import { PaypalSubscribeButton } from "@/components/PaypalSubscribeButton";
import { FREE_LIMITS, PAID_PLANS, TRIAL_DAYS, type BillingStatus, type PaidPlanId } from "@/lib/billing";
import { formatWhen } from "@/lib/format";
import { resolvePaypalCheckout } from "@/lib/paypal";
import { loadActorFromRequest } from "@/lib/session";

export async function PricingPlans({
  status,
  inquiries,
  selectedPlan,
}: {
  status?: BillingStatus;
  inquiries?: Array<{
    id: string;
    name: string;
    organization: string;
    message: string;
    createdAt: string;
    replyAddress: string | null;
  }>;
  selectedPlan?: PaidPlanId | null;
}) {
  const [paypal, actor] = await Promise.all([resolvePaypalCheckout(), loadActorFromRequest()]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Pricing</h1>
          <p>
            Start with {TRIAL_DAYS} days of full access. No credit card is required. After the trial, Gildline stays
            usable on a limited free plan unless a paid plan is active.
          </p>
        </div>
      </header>

      {status ? (
        <p className="banner">
          {status.plan === "paid"
            ? "Paid plan. Full access is on for this workshop."
            : status.fullAccess
              ? `${status.label}. The trial includes every paid feature.`
              : "The trial has ended. This workshop is on the free plan."}
        </p>
      ) : null}

      {selectedPlan ? (
        <p className="banner">
          {PAID_PLANS.find((plan) => plan.id === selectedPlan)?.name} is selected.{" "}
          {actor
            ? "Use the PayPal button on that plan to subscribe. Paid access starts only after the server confirms the subscription."
            : "Sign in to continue to PayPal checkout for that plan."}
        </p>
      ) : null}

      <section className="grid grid-2">
        <article className="card stack">
          <h2>Free trial</h2>
          <p className="price">
            {TRIAL_DAYS} days <span>of full access</span>
          </p>
          <p>Every paid feature is open during the trial. No credit card is required.</p>
        </article>
        <article className="card stack">
          <h2>Free plan after the trial</h2>
          <ul className="plain-list">
            <li>Up to {FREE_LIMITS.projects} projects</li>
            <li>Up to {FREE_LIMITS.alertRules} alert rules</li>
            <li>Logs from the last {FREE_LIMITS.logDays} days</li>
            <li>Watch for the last day or last week</li>
            <li>Import up to {FREE_LIMITS.importRows} rows at a time</li>
            <li>Boards, reviews, runs, and existing workshop data stay available</li>
          </ul>
        </article>
      </section>

      <section className="grid grid-3" style={{ marginTop: 16 }}>
        {PAID_PLANS.map((plan) => (
          <article
            key={plan.id}
            id={`plan-${plan.id}`}
            className={selectedPlan === plan.id ? "card stack price-card selected" : "card stack price-card"}
          >
            <h2>{plan.name}</h2>
            <p className="price">
              {plan.price} <span>{plan.cadence}</span>
            </p>
            <p className="muted">{plan.id === "monthly" ? "Billed monthly" : plan.monthlyEquivalent}</p>
            <p className="muted">PayPal subscription</p>
            <ul className="plain-list">
              <li>Unlimited projects and alert rules</li>
              <li>Logs and Watch for the last month</li>
              <li>Larger imports</li>
              <li>Every current Gildline feature</li>
            </ul>
            <PaypalSubscribeButton
              planId={plan.id}
              paypalPlanId={paypal.plans[plan.id]}
              clientId={paypal.clientId}
              workspaceId={actor?.workspaceId ?? ""}
              active={paypal.active}
              signedIn={Boolean(actor)}
              sandbox={paypal.sandbox}
              reason={paypal.reason}
              detail={paypal.detail}
            />
          </article>
        ))}
      </section>

      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card stack">
          <h2>Enterprise</h2>
          <p className="price">Contact us</p>
          <p>For a larger shop that wants a conversation about Gildline. No price is listed here.</p>
        </article>
        {inquiries ? (
          <EnterpriseForm />
        ) : (
          <article className="card stack">
            <h2>Enterprise inquiry</h2>
            <p className="muted">
              Create a workshop to send an inquiry. The request is saved for the owner to read. Gildline does not send
              email.
            </p>
            <a className="btn" href="/sign-up">
              Create account
            </a>
          </article>
        )}
      </section>

      {inquiries ? (
        <article className="card" style={{ marginTop: 16 }}>
          <h2>Saved inquiries</h2>
          <p className="muted">The workshop owner can read Enterprise requests here. Gildline does not email them.</p>
          {inquiries.length === 0 ? <p className="muted">No inquiries yet.</p> : null}
          <div className="stack">
            {inquiries.map((inquiry) => (
              <div key={inquiry.id}>
                <strong>
                  {inquiry.name} · {inquiry.organization}
                </strong>
                <p style={{ margin: "4px 0" }}>{inquiry.message}</p>
                <p className="muted">
                  {formatWhen(inquiry.createdAt)}
                  {inquiry.replyAddress ? ` · reply address kept: ${inquiry.replyAddress}` : ""}
                </p>
              </div>
            ))}
          </div>
        </article>
      ) : null}

      <p className="muted" style={{ marginTop: 16 }}>
        PayPal is the payment method. Paid access starts only after the server confirms the PayPal subscription.
        A browser approval does not grant paid access by itself.
      </p>
    </>
  );
}
