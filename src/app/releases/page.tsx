import Link from "next/link";
import { DeployForm } from "@/components/CapabilityForms";
import { ReleaseCheckButton } from "@/components/WorkshopForms";
import { formatWhen } from "@/lib/format";
import { ensureReleaseCheck } from "@/lib/release-health";
import { listDeployments, listRuns } from "@/lib/store";

function checkLabel(status: string): string {
  if (status === "worse") return "Made the service worse";
  if (status === "better") return "Improved";
  if (status === "steady") return "Held steady";
  return "Check not completed";
}

export default async function ReleasesPage() {
  const [deployments, runs] = await Promise.all([listDeployments(), listRuns()]);
  const passed = runs.filter((run) => run.executed && run.status === "passed");
  const recent = deployments.slice(0, 12);
  const checks = await Promise.all(recent.map((item) => ensureReleaseCheck(item.id)));
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Releases</h1>
          <p>
            Deploy a passed build into a local test or live environment. Each release compares monitoring from before and after the deploy.
            {process.env.GILDLINE_DEPLOY_TARGET?.trim()
              ? " A remote deploy target is configured, and a failed remote copy marks the release failed."
              : " Releases stay on this server unless a remote deploy target is configured."}
          </p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>Deploy</h2>
          <DeployForm runs={passed.map((run) => ({ id: run.id, label: `${run.projectKey} ${run.commitLabel} ${run.ref}` }))} />
        </article>
        <article className="card">
          <h2>Recent deploys</h2>
          {recent.length === 0 ? <p className="muted">No deploys yet.</p> : null}
          {recent.map((item, index) => {
            const check = checks[index];
            return (
              <div key={item.id} className="commit-row">
                <strong>
                  {item.projectKey} · {item.environment}
                </strong>
                <div className="muted">
                  {item.status} · {formatWhen(item.deployedAt)}
                  {item.url ? (
                    <>
                      {" · "}
                      <Link href={item.url}>Open</Link>
                    </>
                  ) : null}
                  {item.runId ? (
                    <>
                      {" · "}
                      <Link href={`/timeline/${item.runId}`}>Timeline</Link>
                    </>
                  ) : item.commitSha ? (
                    <>
                      {" · "}
                      <Link href={`/timeline/${item.commitSha}`}>Timeline</Link>
                    </>
                  ) : null}
                </div>
                {check ? (
                  <div className="stack" style={{ marginTop: 8 }}>
                    <strong>{checkLabel(check.status)}</strong>
                    <p className="muted">{check.summary}</p>
                    {check.status !== "incomplete" ? (
                      <p className="muted">
                        Error rate {formatRate(check.beforeErrorRate)} before, {formatRate(check.afterErrorRate)} after.
                        Response time {formatMs(check.beforeLatencyMs)} before, {formatMs(check.afterLatencyMs)} after.
                      </p>
                    ) : null}
                    <ReleaseCheckButton deploymentId={item.id} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </article>
      </div>
    </>
  );
}

function formatRate(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

function formatMs(value: number | null): string {
  return value === null ? "—" : `${Math.round(value)} ms`;
}
