import Link from "next/link";
import { notFound } from "next/navigation";
import { RunPoller } from "@/components/RunPoller";
import { StatusPill } from "@/components/StatusPill";
import { formatDuration, formatWhen, runStatusLabel } from "@/lib/format";
import { routeId } from "@/lib/route-id";
import { getRun } from "@/lib/store";

export default async function RunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await getRun(routeId(id));
  if (!run) notFound();
  return (
    <>
      <RunPoller active={run.status === "running"} />
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/runs">Runs</Link> / {run.projectKey}
          </p>
          <h1>{run.name}</h1>
          <p>
            {run.projectName} · started {formatWhen(run.startedAt)}
          </p>
        </div>
        <StatusPill value={run.status} label={runStatusLabel(run.status)} />
      </header>
      <article className="card">
        <table className="table">
          <tbody>
            <tr>
              <th>Duration</th>
              <td>{run.status === "running" ? "Still running" : formatDuration(run.durationMs)}</td>
            </tr>
            <tr>
              <th>Ref</th>
              <td>{run.ref || "—"}</td>
            </tr>
            <tr>
              <th>Commit</th>
              <td>
                {run.commitLabel || "—"}
                {run.commitLabel ? (
                  <>
                    {" · "}
                    <Link href={`/timeline/${run.id}`}>Open timeline</Link>
                  </>
                ) : null}
              </td>
            </tr>
            <tr>
              <th>Triggered by</th>
              <td>{run.triggeredBy || "—"}</td>
            </tr>
            <tr>
              <th>How it ran</th>
              <td>{run.executed ? "Gildline executed this build" : "Recorded from elsewhere; Gildline did not execute it"}</td>
            </tr>
          </tbody>
        </table>
      </article>
      <article className="card" style={{ marginTop: 16 }}>
        <h2>Output</h2>
        {run.logText ? <pre className="log-block">{run.logText}</pre> : <p className="muted">No output was stored for this run.</p>}
      </article>
    </>
  );
}
