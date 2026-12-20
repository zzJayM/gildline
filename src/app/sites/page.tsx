import { SiteForm } from "@/components/CapabilityForms";
import { currentActor } from "@/lib/actor";
import { listRepositories } from "@/lib/repos";
import { listSites } from "@/lib/sites";

export default async function SitesPage() {
  const [sites, repositories, actor] = await Promise.all([listSites(), listRepositories(), currentActor()]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Sites</h1>
          <p>Publish a static website from a repository branch. The site is served by this Gildline server.</p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>Publish</h2>
          <SiteForm repositories={repositories.map((repo) => ({ id: repo.id, name: repo.name }))} />
        </article>
        <article className="card">
          <h2>Sites</h2>
          {sites.length === 0 ? <p className="muted">No sites yet.</p> : null}
          {sites.map((site) => (
            <div key={site.id} className="commit-row">
              <strong>{site.name}</strong>
              <div className="muted">
                {site.branch}
                {site.folder ? ` / ${site.folder}` : ""} · {site.published ? "Published" : "Not published"}
                {site.published ? (
                  <>
                    {" · "}
                    <a href={`/pages/${actor.workspaceSlug}/${site.name}/`}>Open</a>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </article>
      </div>
    </>
  );
}
