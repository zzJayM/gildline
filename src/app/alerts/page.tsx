import { AlertRuleForm, AlertRuleToggle, EvaluateButton } from "@/components/AlertForms";
import { ChannelForm } from "@/components/CapabilityForms";
import { deliveryMode, listChannels, listDeliveries } from "@/lib/delivery";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { alertKindLabel, deliveryKindLabel, deliveryStatusLabel, formatWhen } from "@/lib/format";
import { FREE_LIMITS } from "@/lib/billing";
import { billingStatus, listAlertRules, listFirings, listProjects, workshopMeta } from "@/lib/store";

export default async function AlertsPage() {
  const [rules, firings, projects, meta, billing, channels, deliveries] = await Promise.all([
    listAlertRules(),
    listFirings(),
    listProjects(),
    workshopMeta(),
    billingStatus(),
    listChannels(),
    listDeliveries(),
  ]);
  const active = firings.filter((firing) => firing.status === "firing");
  const recent = firings.filter((firing) => firing.status === "resolved").slice(0, 8);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Alerts</h1>
          <p>Rules that watch failed runs, success rate, error logs, open work, and service error rates.</p>
        </div>
        <EvaluateButton />
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      {!billing.fullAccess ? (
        <p className="banner">
          The free plan includes up to {FREE_LIMITS.alertRules} alert rules. Existing rules stay available.
        </p>
      ) : null}
      <section className="grid grid-2">
        <article className="card">
          <h2>Firing now</h2>
          {active.length === 0 ? <p className="muted">Nothing is firing.</p> : null}
          <div className="stack">
            {active.map((firing) => (
              <div key={firing.id}>
                <div className="spread">
                  <strong>{firing.ruleName}</strong>
                  <StatusPill value="firing" label="Firing" />
                </div>
                <p className="muted">
                  {firing.message} · {formatWhen(firing.firedAt)}
                </p>
              </div>
            ))}
          </div>
        </article>
        <article className="card">
          <h2>Recently resolved</h2>
          {recent.length === 0 ? <p className="muted">No resolved alerts yet.</p> : null}
          <div className="stack">
            {recent.map((firing) => (
              <div key={firing.id}>
                <strong>{firing.ruleName}</strong>
                <p className="muted">{firing.message}</p>
              </div>
            ))}
          </div>
        </article>
      </section>
      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Rules</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Watch</th>
                <th className="rule-action"></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <strong>{rule.name}</strong>
                    <div className="muted">
                      {rule.projectKey ?? "Workshop"} · threshold {rule.threshold} · {rule.windowMinutes} min
                    </div>
                  </td>
                  <td>{alertKindLabel(rule.kind)}</td>
                  <td className="rule-action">
                    <AlertRuleToggle rule={rule} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        <AlertRuleForm projects={projects} />
      </section>
      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Outside delivery</h2>
          <p className="muted">
            {deliveryMode() === "live"
              ? "Live delivery is on. Slack and PagerDuty can send when their channel is configured. Email sends only when an SMTP relay is also configured."
              : "Delivery is recorded locally. Gildline does not send email, Slack, or PagerDuty messages unless the server is started with live delivery."}
          </p>
          {channels.length === 0 ? <p className="muted">No channel is configured.</p> : null}
          {channels.map((channel) => (
            <p key={channel.id}>
              {channel.label} · {deliveryKindLabel(channel.kind)} · {channel.configured ? "Configured" : "Not configured"}
            </p>
          ))}
          <h3>Recent attempts</h3>
          {deliveries.length === 0 ? <p className="muted">No delivery attempts yet.</p> : null}
          {deliveries.map((item) => (
            <p key={item.id} className="muted">
              {deliveryKindLabel(item.kind)} · {deliveryStatusLabel(item.status)} · {item.detail}
            </p>
          ))}
        </article>
        <article className="card">
          <h2>Add a channel</h2>
          <ChannelForm />
        </article>
      </section>
    </>
  );
}
