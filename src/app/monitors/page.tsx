import { CheckNowButton, MonitorCreateForm } from "@/components/MonitorForms";
import { StatusPill } from "@/components/StatusPill";
import { formatRelative, formatWhen, serviceStatusLabel } from "@/lib/format";
import { listMonitors } from "@/lib/monitor";
import { listProjects } from "@/lib/store";

function formatPercentValue(value: number | null): string {
  return value === null ? "—" : `${Math.round(value)}%`;
}

export default async function MonitorsPage() {
  const [monitors, projects] = await Promise.all([listMonitors(), listProjects()]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Monitors</h1>
          <p>Live HTTP checks and server agents. A source is marked stale if nothing arrives for two minutes.</p>
        </div>
        <CheckNowButton />
      </header>
      <div className="grid grid-2">
        <article className="card">
          {monitors.length === 0 ? <p className="muted">No live monitors yet.</p> : null}
          <table className="table monitor-table">
            <thead>
              <tr>
                <th>Monitor</th>
                <th>Status</th>
                <th>Seen</th>
                <th>Live data</th>
              </tr>
            </thead>
            <tbody>
              {monitors.map((monitor) => (
                <tr key={monitor.id}>
                  <td>
                    {monitor.name}
                    <div className="muted">
                      {monitor.kind === "http" ? monitor.url : "Agent reports CPU, memory, disk, and logs"}
                    </div>
                  </td>
                  <td>
                    <StatusPill
                      value={monitor.stale ? "down" : monitor.lastStatus === "healthy" ? "healthy" : monitor.lastStatus === "degraded" ? "degraded" : "down"}
                      label={
                        monitor.stale
                          ? "Stale"
                          : monitor.lastStatus === "healthy" || monitor.lastStatus === "degraded" || monitor.lastStatus === "down"
                            ? serviceStatusLabel(monitor.lastStatus)
                            : "Waiting"
                      }
                    />
                  </td>
                  <td>
                    {monitor.lastSeenAt ? (
                      <>
                        {formatWhen(monitor.lastSeenAt)}
                        <div className="muted">{formatRelative(monitor.lastSeenAt)}</div>
                      </>
                    ) : (
                      "Never"
                    )}
                  </td>
                  <td>
                    {monitor.kind === "http"
                      ? monitor.lastLatencyMs === null
                        ? "—"
                        : `${monitor.lastLatencyMs} ms`
                      : `CPU ${formatPercentValue(monitor.lastCpu)} · Mem ${formatPercentValue(monitor.lastMemory)} · Disk ${formatPercentValue(monitor.lastDisk)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        <div className="stack">
          <MonitorCreateForm projects={projects} />
          <article className="card stack">
            <h2>Server agent</h2>
            <p className="muted">
              After you create an agent monitor, run the helper on that server with the token. It reports CPU, memory,
              disk, and recent logs.
            </p>
            <pre className="log-block">{`GILDLINE_AGENT_URL=http://HOST/api/agent/report \\
GILDLINE_AGENT_TOKEN=TOKEN \\
node scripts/gildline-agent.mjs`}</pre>
          </article>
        </div>
      </div>
    </>
  );
}
