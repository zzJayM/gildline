"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Issue, Person, Project } from "@/lib/types";

export function ReviewForm({
  projects,
  people,
  issues,
}: {
  projects: Project[];
  people: Person[];
  issues: Issue[];
}) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const projectIssues = issues.filter((issue) => issue.projectId === projectId);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      const review = await sendJson<{ id: string }>("/api/reviews", "POST", {
        projectId,
        title: String(formData.get("title") ?? ""),
        summary: String(formData.get("summary") ?? ""),
        authorId: String(formData.get("authorId") ?? "") || null,
        reviewerId: String(formData.get("reviewerId") ?? "") || null,
        sourceRef: String(formData.get("sourceRef") ?? ""),
        targetRef: String(formData.get("targetRef") ?? "main"),
        issueId: String(formData.get("issueId") ?? "") || null,
      });
      router.push(`/reviews/${review.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the review");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" action={onSubmit}>
      <h2>Propose a change</h2>
      <label className="field">
        <span>Project</span>
        <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Title</span>
        <input name="title" required maxLength={160} />
      </label>
      <label className="field">
        <span>Summary</span>
        <textarea name="summary" maxLength={2000} />
      </label>
      <div className="grid grid-2">
        <label className="field">
          <span>From</span>
          <input name="sourceRef" required maxLength={80} placeholder="hold-through-payment" />
        </label>
        <label className="field">
          <span>Into</span>
          <input name="targetRef" defaultValue="main" maxLength={80} />
        </label>
      </div>
      <div className="grid grid-2">
        <label className="field">
          <span>Author</span>
          <select name="authorId" defaultValue={people[0]?.id ?? ""}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Reviewer</span>
          <select name="reviewerId" defaultValue={people[1]?.id ?? ""}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Linked issue</span>
        <select name="issueId" defaultValue="">
          <option value="">None</option>
          {projectIssues.map((issue) => (
            <option key={issue.id} value={issue.id}>
              {issue.projectKey}-{issue.number} {issue.title}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Open review"}
      </button>
    </form>
  );
}
