import Link from "next/link";
import { StatusPageForm } from "@/components/WorkshopForms";
import { currentActor } from "@/lib/actor";
import { listStatusPages } from "@/lib/status-pages";
import { listProjects, listServices } from "@/lib/store";

export default async function StatusSettingsPage() {
  const [projects, services, pages, actor] = await Promise.all([
    listProjects(),
    listServices(),
    listStatusPages(),
    currentActor(),
  ]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Status pages</h1>
          <p>Choose which services customers can see. An unpublished page stays inside this workshop.</p>
        </div>
      </header>
      {actor.role !== "owner" ? <p className="banner">Only a workshop owner can publish or change a status page.</p> : null}
      <div className="stack">
        {projects.map((project) => {
          const page = pages.find((item) => item.projectId === project.id);
          return (
            <div key={project.id} className="stack">
              {page?.published ? (
                <p>
                  {project.name} public page:{" "}
                  <Link href={`/status/${actor.workspaceSlug}/${page.slug}`}>
                    /status/{actor.workspaceSlug}/{page.slug}
                  </Link>
                </p>
              ) : null}
              <StatusPageForm
                project={project}
                services={services.filter((service) => service.projectId === project.id)}
                initial={
                  page
                    ? { title: page.title, slug: page.slug, published: page.published, serviceIds: page.serviceIds }
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </>
  );
}
