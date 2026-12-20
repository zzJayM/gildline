import { BarChart, LineChart } from "@/components/Charts";
import { RangeFilters } from "@/components/RangeFilters";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { formatDuration, formatPercent, formatRelative, formatWhen, serviceStatusLabel } from "@/lib/format";
import { billingStatus, dashboard, listProjects, workshopMeta } from "@/lib/store";
import { parseRange } from "@/lib/time";

export default async function WatchPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; project?: string }>;
}) {
  const params = await searchParams;
  const requestedRange = parseRange(params.range);
  const [projects, meta, billing] = await Promise.all([listProjects(), workshopMeta(), billingStatus()]);
  const range = !billing.fullAccess && requestedRange === "30d" ? "7d" : requestedRange;
  const projectKey = projects.some((project) => project.key === params.project?.toUpperCase())
    ? params.project?.toUpperCase()
    : undefined;
  const data = await dashboard(range, projectKey);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Watch</h1>
          <p>Delivery and reliability for the chosen window: builds, deploys, open work, and service health.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      {!billing.fullAccess ? (
        <p className="banner">The free plan shows Watch for the last day or last week. Last month is part of the paid plans.</p>
      ) : null}
      <RangeFilters
        range={range}
        projectKey={projectKey}
        projects={projects}
        action="/watch"
        allowMonth={billing.fullAccess}
      />
      <section className="grid grid-4">
        <article className="card measure">
          <span className="label">Build success</span>
          <span className="value">{formatPercent(data.successRate)}</span>
        </article>
        <article className="card measure">
          <span className="label">Median run</span>
          <span className="value">{data.medianDurationMs === null ? "—" : formatDuration(data.medianDurationMs)}</span>
        </article>
        <article className="card measure">
          <span className="label">Deploys</span>
          <span className="value">{data.deployCount}</span>
        </article>
        <article className="card measure">
          <span className="label">Open issues</span>
          <span className="value">{data.openIssues}</span>
        </article>
      </section>
      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Build success</h2>
          <LineChart points={data.successSeries} unit="%" />
        </article>
        <article className="card">
          <h2>Run duration</h2>
          <LineChart points={data.durationSeries} unit=" ms" />
        </article>
        <article className="card">
          <h2>Deployments</h2>
          <BarChart points={data.deploySeries} />
        </article>
        <article className="card">
          <h2>Error logs</h2>
          <BarChart points={data.errorSeries} />
        </article>
        <article className="card">
          <h2>Service latency</h2>
          <LineChart points={data.latencySeries} unit=" ms" />
        </article>
        <article className="card">
          <h2>Service health</h2>
          <p className="muted">
            {data.healthyServices} of {data.serviceCount} services are healthy.
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Status</th>
                <th>Latency</th>
                <th>Last received</th>
                <th>Source</th>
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
                  <td>
                    {formatWhen(service.checkedAt)}
                    <div className="muted">{formatRelative(service.checkedAt)}</div>
                  </td>
                  <td>{service.lastSource === "stored" ? "Stored check" : service.lastSource}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      </section>
    </>
  );
}
