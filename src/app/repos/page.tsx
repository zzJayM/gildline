import Link from "next/link";
import { RepoCreateForm } from "@/components/RepoForms";
import { GithubImportForm } from "@/components/WorkshopForms";
import { listProjects } from "@/lib/store";
import { listRepositories } from "@/lib/repos";
import { currentActor } from "@/lib/actor";

export default async function ReposPage() {
  const [repos, projects, actor] = await Promise.all([listRepositories(), listProjects(), currentActor()]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Repositories</h1>
          <p>Host Git repositories for this workshop. Clone, push, and pull over HTTP or SSH.</p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          {repos.length === 0 ? <p className="muted">No repositories yet.</p> : null}
          <div className="stack">
            {repos.map((repo) => (
              <Link key={repo.id} href={`/repos/${repo.name}`} className="card">
                <h2>{repo.name}</h2>
                <p className="muted">{repo.summary || "No summary yet."}</p>
                <p className="muted">
                  Clone with <code>{`/git/${actor.workspaceSlug}/${repo.name}.git`}</code>
                </p>
              </Link>
            ))}
          </div>
        </article>
        <div className="stack">
          <RepoCreateForm projects={projects} />
          <GithubImportForm />
        </div>
      </div>
    </>
  );
}
