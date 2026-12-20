import { BarChart } from "@/components/Charts";
import { LogForm } from "@/components/LogForm";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { formatWhen } from "@/lib/format";
import { seriesFromBuckets } from "@/lib/metrics";
import { billingStatus, listEvents, listProjects, listServices, workshopMeta } from "@/lib/store";
import { parseRange, rangeStart } from "@/lib/time";
import { EVENT_LEVELS } from "@/lib/types";

export default async function LogsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; project?: string; level?: string; q?: string }>;
}) {
  const params = await searchParams;
  const requestedRange = parseRange(params.range);
  const [projects, services, meta, billing] = await Promise.all([
    listProjects(),
    listServices(),
    workshopMeta(),
    billingStatus(),
  ]);
  const range = !billing.fullAccess && requestedRange === "30d" ? "7d" : requestedRange;
  const project = projects.find((item) => item.key === params.project?.toUpperCase());
  const level = EVENT_LEVELS.includes(params.level as (typeof EVENT_LEVELS)[number]) ? params.level : undefined;
  const events = await listEvents({
    projectId: project?.id,
    level,
    query: params.q,
    since: rangeStart(range),
  });
  const volume = seriesFromBuckets(
    range,
    events.map((event) => ({ at: event.recordedAt, value: 1 })),
    "sum",
  );

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Logs</h1>
          <p>Events from the workshop and its services. Filter by time, project, level, or a phrase.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      {!billing.fullAccess ? (
        <p className="banner">The free plan keeps the last 7 days of logs. Older logs stay stored, and paid plans can open the last month.</p>
      ) : null}
      <form className="filters">
        <select name="range" defaultValue={range}>
          <option value="1d">Last day</option>
          <option value="7d">Last week</option>
          {billing.fullAccess ? <option value="30d">Last month</option> : null}
        </select>
        <select name="project" defaultValue={project?.key ?? ""}>
          <option value="">Every project</option>
          {projects.map((item) => (
            <option key={item.id} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
        <select name="level" defaultValue={level ?? ""}>
          <option value="">Every level</option>
          {EVENT_LEVELS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <input name="q" defaultValue={params.q ?? ""} placeholder="Search messages" />
        <button className="btn secondary" type="submit">
          Filter
        </button>
      </form>
      <div className="grid grid-2">
        <div className="stack">
          <article className="card">
            <h2>Volume</h2>
            <BarChart points={volume} />
          </article>
          <article className="card">
            {events.length === 0 ? <p className="muted">No logs match this window.</p> : null}
            {events.map((event) => (
              <div key={event.id} className="log">
                <StatusPill value={event.level} />
                <span className="muted">{event.projectKey ?? "—"}</span>
                <div>
                  <div>{event.message}</div>
                  <div className="muted">
                    {event.source}
                    {event.serviceName && event.serviceName !== event.source ? ` · ${event.serviceName}` : ""}
                  </div>
                </div>
                <span className="muted">{formatWhen(event.recordedAt)}</span>
              </div>
            ))}
          </article>
        </div>
        <LogForm projects={projects} services={services} />
      </div>
    </>
  );
}
