import Link from "next/link";
import { Landing } from "@/components/Landing";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { formatPercent, formatRelative, formatWhen, runStatusLabel, serviceStatusLabel } from "@/lib/format";
import { loadActorFromRequest } from "@/lib/session";
import { bench } from "@/lib/store";

export default async function BenchPage() {
  const actor = await loadActorFromRequest();
  if (!actor) return <Landing />;
  const data = await bench();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Bench</h1>
          <p>A single look at open work, waiting reviews, recent runs, and the services those runs feed.</p>
        </div>
        <Link className="btn" href="/intake">
          Bring in data
        </Link>
      </header>
      <SampleBanner sampleData={data.sampleData} />
      <section className="grid grid-4">
        <article className="card measure">
          <span className="label">Open issues</span>
          <span className="value">{data.openIssues}</span>
        </article>
        <article className="card measure">
          <span className="label">Reviews waiting</span>
          <span className="value">{data.waitingReviews}</span>
        </article>
        <article className="card measure">
          <span className="label">Failed runs, 7 days</span>
          <span className="value">{data.failedRuns}</span>
        </article>
        <article className="card measure">
          <span className="label">Alerts firing</span>
          <span className="value">{data.firingAlerts}</span>
        </article>
      </section>

      <section className="grid grid-3" style={{ marginTop: 16 }}>
        {data.projects.map((project) => (
          <Link key={project.id} href={`/projects/${project.key}`} className="card">
            <div className="spread">
              <h2>{project.name}</h2>
              <span className="pill">{project.key}</span>
            </div>
            <p className="muted">{project.summary}</p>
            <div className="row">
              <span>{project.openIssues} open</span>
              {project.lastRunStatus ? (
                <StatusPill value={project.lastRunStatus} label={runStatusLabel(project.lastRunStatus)} />
              ) : null}
            </div>
          </Link>
        ))}
      </section>

      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <div className="spread">
            <h2>Service health</h2>
            <Link href="/watch">Open watch</Link>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Status</th>
                <th>Latency</th>
                <th>Errors</th>
              </tr>
            </thead>
            <tbody>
              {data.services.map((service) => (
                <tr key={service.id}>
                  <td>
                    {service.name}
                    <div className="muted">{service.projectKey}</div>
                  </td>
                  <td>
                    <StatusPill
                      value={service.stale ? "down" : service.status}
                      label={service.stale ? "Stale" : serviceStatusLabel(service.status)}
                    />
                  </td>
                  <td>{service.latencyMs} ms</td>
                  <td>{formatPercent(service.errorRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        <article className="card">
          <div className="spread">
            <h2>Firing alerts</h2>
            <Link href="/alerts">All alerts</Link>
          </div>
          {data.firings.length === 0 ? <p className="muted">No alerts are firing.</p> : null}
          <div className="stack">
            {data.firings.map((firing) => (
              <div key={firing.id}>
                <div className="spread">
                  <strong>{firing.ruleName}</strong>
                  <StatusPill value="firing" label="Firing" />
                </div>
                <p className="muted">{firing.message}</p>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <div className="spread">
            <h2>Recent runs</h2>
            <Link href="/runs">All runs</Link>
          </div>
          <div className="stack">
            {data.recentRuns.map((run) => (
              <Link key={run.id} href={`/runs/${run.id}`} className="spread">
                <span>
                  {run.projectKey} · {run.name}
                  <div className="muted">{formatWhen(run.startedAt)}</div>
                </span>
                <StatusPill value={run.status} label={runStatusLabel(run.status)} />
              </Link>
            ))}
          </div>
        </article>
        <article className="card">
          <div className="spread">
            <h2>Latest logs</h2>
            <Link href="/logs">Open logs</Link>
          </div>
          <div className="stack">
            {data.recentEvents.map((event) => (
              <div key={event.id}>
                <div className="spread">
                  <StatusPill value={event.level} />
                  <span className="muted">{formatRelative(event.recordedAt)}</span>
                </div>
                <p style={{ margin: "6px 0 0" }}>{event.message}</p>
              </div>
            ))}
          </div>
        </article>
      </section>
    </>
  );
}
