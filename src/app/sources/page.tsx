import { SourceForm } from "@/components/CapabilityForms";
import { listSources } from "@/lib/sources";

export default async function SourcesPage() {
  const sources = await listSources();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Sources</h1>
          <p>Connect Prometheus, PostgreSQL, or a cloud HTTP source. Secrets stay on the server and are not shown again.</p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>Add a source</h2>
          <SourceForm />
        </article>
        <article className="card">
          <h2>Configured sources</h2>
          {sources.length === 0 ? <p className="muted">No outside sources yet. Workshop metrics and logs still work in Explore.</p> : null}
          {sources.map((source) => (
            <div key={source.id} className="commit-row">
              <strong>{source.name}</strong>
              <div className="muted">
                {source.kind} · {source.status}
                {source.endpoint ? ` · ${source.endpoint}` : ""}
              </div>
            </div>
          ))}
        </article>
      </div>
    </>
  );
}
