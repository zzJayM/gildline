import { ImportForm, MetricForm, ResetSampleButton } from "@/components/IntakeForms";
import { SampleBanner } from "@/components/SampleBanner";
import { FREE_LIMITS } from "@/lib/billing";
import { billingStatus, listProjects, listServices, workshopMeta } from "@/lib/store";

export default async function IntakePage() {
  const [projects, services, meta, billing] = await Promise.all([
    listProjects(),
    listServices(),
    workshopMeta(),
    billingStatus(),
  ]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Intake</h1>
          <p>Bring in your own events, metrics, runs, and deployments. Saved data stays after a reload.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      {!billing.fullAccess ? (
        <p className="banner">The free plan can import up to {FREE_LIMITS.importRows} rows at a time.</p>
      ) : null}
      <div className="grid grid-2">
        <ImportForm />
        <div className="stack">
          <MetricForm projects={projects} services={services} />
          <article className="card">
            <h2>Example packet</h2>
            <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{`{
  "events": [
    {
      "project": "HARBOR",
      "level": "error",
      "message": "Card check timed out",
      "source": "payment-bridge"
    }
  ],
  "metrics": [
    { "project": "LEDGER", "name": "latency_ms", "value": 240, "service": "ledger-api" }
  ],
  "runs": [
    { "project": "NOTES", "name": "verify-notes", "status": "failed", "durationMs": 54000 }
  ]
}`}</pre>
            <p>
              <a href="/samples/intake.json">Download sample JSON</a>
              {" · "}
              <a href="/samples/intake-events.csv">Download sample CSV</a>
            </p>
          </article>
          <ResetSampleButton />
        </div>
      </div>
    </>
  );
}
