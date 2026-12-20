import Link from "next/link";
import { ProjectForm } from "@/components/ProjectForm";
import { SampleBanner } from "@/components/SampleBanner";
import { FREE_LIMITS } from "@/lib/billing";
import { billingStatus, listIssues, listProjects, workshopMeta } from "@/lib/store";

export default async function ProjectsPage() {
  const [projects, issues, meta, billing] = await Promise.all([
    listProjects(),
    listIssues(),
    workshopMeta(),
    billingStatus(),
  ]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Projects</h1>
          <p>Each project keeps a board, reviews, runs, and the services that belong to it.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      {!billing.fullAccess ? (
        <p className="banner">
          The free plan includes up to {FREE_LIMITS.projects} projects. Existing projects stay available.
        </p>
      ) : null}
      <div className="grid grid-2">
        <div className="stack">
          {projects.map((project) => {
            const open = issues.filter((issue) => issue.projectId === project.id && issue.status !== "done").length;
            return (
              <Link key={project.id} href={`/projects/${project.key}`} className="card">
                <div className="spread">
                  <h2>{project.name}</h2>
                  <span className="pill">{project.key}</span>
                </div>
                <p className="muted">{project.summary}</p>
                <p>{open} open issues</p>
              </Link>
            );
          })}
        </div>
        <ProjectForm />
      </div>
    </>
  );
}
