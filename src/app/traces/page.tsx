import Link from "next/link";
import { TraceForm } from "@/components/CapabilityForms";
import { formatWhen } from "@/lib/format";
import { listTraces } from "@/lib/traces";

export default async function TracesPage() {
  const traces = await listTraces();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Traces</h1>
          <p>Follow one request across the services that handled it.</p>
        </div>
        <TraceForm />
      </header>
      <article className="card">
        {traces.length === 0 ? <p className="muted">No traces yet. Send spans to /api/traces.</p> : null}
        {traces.map((trace) => (
          <div key={trace.traceId} className="commit-row">
            <Link href={`/traces/${trace.traceId}`}>
              <strong>{trace.rootName}</strong>
            </Link>
            <div className="muted">
              {trace.spanCount} spans · {trace.durationMs} ms · {trace.status} · {formatWhen(trace.startedAt)}
            </div>
          </div>
        ))}
      </article>
    </>
  );
}
