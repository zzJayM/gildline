import { PackageForm } from "@/components/CapabilityForms";
import { currentActor } from "@/lib/actor";
import { formatWhen } from "@/lib/format";
import { listPackages, packageMaxBytes } from "@/lib/packages";

export default async function PackagesPage() {
  const [packages, actor] = await Promise.all([listPackages(), currentActor()]);
  const limitMb = Math.round(packageMaxBytes() / 1_000_000);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Packages</h1>
          <p>
            Store package files and container image archives next to the workshop repositories. Files can be up to {limitMb}{" "}
            MB. npm can publish and install through <code>{`/npm/${actor.workspaceSlug}/`}</code> with a workshop access token.
          </p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>Store a file</h2>
          <PackageForm />
        </article>
        <article className="card">
          <h2>Stored</h2>
          {packages.length === 0 ? <p className="muted">Nothing stored yet.</p> : null}
          {packages.map((item) => (
            <div key={item.id} className="commit-row">
              <strong>
                {item.name}@{item.version}
              </strong>
              <div className="muted">
                {item.kind} · {item.sizeBytes} bytes · {formatWhen(item.createdAt)} ·{" "}
                <a href={`/api/packages/${item.id}`}>Download</a>
              </div>
              {item.scanSummary ? <p className="muted">{item.scanSummary}</p> : null}
            </div>
          ))}
        </article>
      </div>
    </>
  );
}
