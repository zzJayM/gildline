import Link from "next/link";
import { notFound } from "next/navigation";
import { routeId } from "@/lib/route-id";
import { getTrace } from "@/lib/traces";

export default async function TraceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const trace = await getTrace(routeId(id));
  if (!trace) notFound();
  const start = new Date(trace.summary.startedAt).getTime();
  const total = Math.max(1, trace.summary.durationMs);
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/traces">Traces</Link> / {trace.summary.traceId}
          </p>
          <h1>{trace.summary.rootName}</h1>
          <p>
            {trace.summary.durationMs} ms · {trace.summary.status}
          </p>
        </div>
      </header>
      <article className="card stack">
        {trace.spans.map((span) => {
          const offset = Math.max(0, new Date(span.startedAt).getTime() - start);
          return (
            <div key={span.spanId}>
              <div className="spread">
                <strong>
                  {span.service} · {span.name}
                </strong>
                <span className="muted">{span.durationMs} ms</span>
              </div>
              <div className="trace-track">
                <div
                  className="trace-bar"
                  style={{ marginLeft: `${(offset / total) * 100}%`, width: `${Math.max(2, (span.durationMs / total) * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </article>
    </>
  );
}
