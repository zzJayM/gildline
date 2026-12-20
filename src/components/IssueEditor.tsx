"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import { issueStatusLabel, priorityLabel } from "@/lib/format";
import { ISSUE_PRIORITIES, ISSUE_STATUSES, type Issue, type IssueNote, type Person } from "@/lib/types";

export function IssueEditor({
  issue,
  notes,
  people,
}: {
  issue: Issue;
  notes: IssueNote[];
  people: Person[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(issue.title);
  const [body, setBody] = useState(issue.body);
  const [status, setStatus] = useState(issue.status);
  const [priority, setPriority] = useState(issue.priority);
  const [assigneeId, setAssigneeId] = useState(issue.assigneeId ?? "");
  const [labels, setLabels] = useState(issue.labels.join(", "));
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson(`/api/issues/${issue.id}`, "PATCH", {
        title,
        body,
        status,
        priority,
        assigneeId: assigneeId || null,
        labels,
      });
      setOk("Issue saved.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the issue");
    } finally {
      setPending(false);
    }
  }

  async function addNote(formData: FormData) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson(`/api/issues/${issue.id}/notes`, "POST", {
        body: String(formData.get("note") ?? ""),
      });
      setOk("Note added.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the note");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid grid-2">
      <form className="card stack" onSubmit={(event) => void save(event)}>
        <h2>Issue</h2>
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={160} />
        </label>
        <label className="field">
          <span>Details</span>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={4000} />
        </label>
        <div className="grid grid-2">
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as Issue["status"])}>
              {ISSUE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {issueStatusLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Priority</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value as Issue["priority"])}>
              {ISSUE_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {priorityLabel(value)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Assignee</span>
          <select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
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
          <input value={labels} onChange={(event) => setLabels(event.target.value)} />
        </label>
        {error ? <p className="error-text">{error}</p> : null}
        {ok ? <p className="ok-text">{ok}</p> : null}
        <button className="btn" disabled={pending} type="submit">
          {pending ? "Saving…" : "Save issue"}
        </button>
      </form>
      <div className="stack">
        <article className="card">
          <h2>Notes</h2>
          <div className="stack">
            {notes.length === 0 ? <p className="muted">No notes yet.</p> : null}
            {notes.map((note) => (
              <div key={note.id}>
                <strong>{note.authorName ?? "Workshop"}</strong>
                <p style={{ margin: "4px 0 0" }}>{note.body}</p>
              </div>
            ))}
          </div>
        </article>
        <form className="card stack" action={addNote}>
          <label className="field">
            <span>Add a note</span>
            <textarea name="note" required maxLength={2000} />
          </label>
          <button className="btn secondary" disabled={pending} type="submit">
            Add note
          </button>
        </form>
      </div>
    </div>
  );
}
