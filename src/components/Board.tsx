"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { sendJson } from "@/lib/client";
import { issueStatusLabel, priorityLabel } from "@/lib/format";
import { ISSUE_STATUSES, type Issue, type Person } from "@/lib/types";
import { StatusPill } from "./StatusPill";

export function Board({
  projectKey,
  issues,
  people,
}: {
  projectKey: string;
  issues: Issue[];
  people: Person[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  const visible = useMemo(() => {
    return issues.filter((issue) => {
      const haystack = `${issue.title} ${issue.labels.join(" ")}`.toLowerCase();
      if (query && !haystack.includes(query.toLowerCase())) return false;
      if (assignee && issue.assigneeId !== assignee) return false;
      return true;
    });
  }, [issues, query, assignee]);

  async function moveIssue(id: string, status: Issue["status"]) {
    setError("");
    setOk("");
    try {
      await sendJson(`/api/issues/${id}`, "PATCH", { status });
      setOk("Issue moved.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move the issue");
    }
  }

  async function createIssue(formData: FormData) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson("/api/issues", "POST", {
        projectKey,
        title: String(formData.get("title") ?? ""),
        body: String(formData.get("body") ?? ""),
        status: String(formData.get("status") ?? "backlog"),
        priority: String(formData.get("priority") ?? "medium"),
        assigneeId: String(formData.get("assigneeId") ?? "") || null,
        labels: String(formData.get("labels") ?? ""),
      });
      setOk("Issue added.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the issue");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="filters">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter issues" />
        <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </div>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <div className="board">
        {ISSUE_STATUSES.map((status) => (
          <section
            key={status}
            className="column"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              const id = event.dataTransfer.getData("text/issue-id");
              if (id) void moveIssue(id, status);
            }}
          >
            <h2>
              {issueStatusLabel(status)} · {visible.filter((issue) => issue.status === status).length}
            </h2>
            {visible
              .filter((issue) => issue.status === status)
              .map((issue) => (
                <Link
                  key={issue.id}
                  href={`/projects/${projectKey}/issues/${issue.number}`}
                  className="issue-card"
                  draggable
                  onDragStart={(event) => event.dataTransfer.setData("text/issue-id", issue.id)}
                >
                  <div className="spread">
                    <span className="muted">
                      {projectKey}-{issue.number}
                    </span>
                    <StatusPill value={issue.priority} label={priorityLabel(issue.priority)} />
                  </div>
                  <strong>{issue.title}</strong>
                  <div className="muted">{issue.assigneeName ?? "Unassigned"}</div>
                </Link>
              ))}
          </section>
        ))}
      </div>
      <form className="card stack" action={createIssue}>
        <h2>New issue</h2>
        <label className="field">
          <span>Title</span>
          <input name="title" required maxLength={160} />
        </label>
        <label className="field">
          <span>Details</span>
          <textarea name="body" maxLength={4000} />
        </label>
        <div className="grid grid-2">
          <label className="field">
            <span>Status</span>
            <select name="status" defaultValue="backlog">
              {ISSUE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {issueStatusLabel(status)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Priority</span>
            <select name="priority" defaultValue="medium">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
        </div>
        <div className="grid grid-2">
          <label className="field">
            <span>Assignee</span>
            <select name="assigneeId" defaultValue="">
              <option value="">Unassigned</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Labels</span>
            <input name="labels" placeholder="checkout, reliability" />
          </label>
        </div>
        <button className="btn" disabled={pending} type="submit">
          {pending ? "Saving…" : "Add issue"}
        </button>
      </form>
    </div>
  );
}
