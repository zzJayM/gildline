import Link from "next/link";
import { RunForm } from "@/components/RunForm";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { formatDuration, formatWhen, runStatusLabel } from "@/lib/format";
import { listProjects, listRuns, workshopMeta } from "@/lib/store";
import { RUN_STATUSES } from "@/lib/types";

export default async function RunsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; project?: string }>;
}) {
  const params = await searchParams;
  const [projects, meta] = await Promise.all([listProjects(), workshopMeta()]);
  const project = projects.find((item) => item.key === params.project?.toUpperCase());
  const status = RUN_STATUSES.includes(params.status as (typeof RUN_STATUSES)[number]) ? params.status : undefined;
  const runs = await listRuns({ projectId: project?.id, status });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Runs</h1>
          <p>Builds that Gildline ran, plus any runs recorded from elsewhere. Open a run to read its output.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      <form className="filters">
        <select name="status" defaultValue={status ?? ""}>
          <option value="">Every status</option>
          {RUN_STATUSES.map((value) => (
            <option key={value} value={value}>
              {runStatusLabel(value)}
            </option>
          ))}
        </select>
        <select name="project" defaultValue={project?.key ?? ""}>
          <option value="">Every project</option>
          {projects.map((item) => (
            <option key={item.id} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
        <button className="btn secondary" type="submit">
          Filter
        </button>
      </form>
      <div className="grid grid-2">
        <article className="card">
          <table className="table">
            <thead>
              <tr>
                <th>Run</th>
                <th>Status</th>
                <th>Duration</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 40).map((run) => (
                <tr key={run.id}>
                  <td>
                    <Link href={`/runs/${run.id}`}>
                      {run.projectKey} · {run.name}
                    </Link>
                    <div className="muted">
                      {run.ref} · {run.commitLabel || "no commit"}
                    </div>
                  </td>
                  <td>
                    <StatusPill value={run.status} label={runStatusLabel(run.status)} />
                  </td>
                  <td>{run.status === "running" ? "—" : formatDuration(run.durationMs)}</td>
                  <td>{formatWhen(run.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        <RunForm projects={projects} />
      </div>
    </>
  );
}
