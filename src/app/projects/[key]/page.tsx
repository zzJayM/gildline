import Link from "next/link";
import { notFound } from "next/navigation";
import { Board } from "@/components/Board";
import { getProjectByKey, listIssues, listPeople } from "@/lib/store";
import { listRepositories } from "@/lib/repos";

export default async function ProjectBoardPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const project = await getProjectByKey(key);
  if (!project) notFound();
  const [issues, people, repos] = await Promise.all([listIssues(project.id), listPeople(), listRepositories()]);
  const linked = repos.find((repo) => repo.projectId === project.id);
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/projects">Projects</Link> / {project.key}
          </p>
          <h1>{project.name}</h1>
          <p>{project.summary}</p>
          {linked ? (
            <p>
              Repository <Link href={`/repos/${linked.name}`}>{linked.name}</Link>
            </p>
          ) : (
            <p className="muted">
              No repository connected yet. <Link href="/repos">Create one</Link>
            </p>
          )}
        </div>
      </header>
      <Board projectKey={project.key} issues={issues} people={people} />
    </>
  );
}
