"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project } from "@/lib/types";

export function RunForm({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await sendJson("/api/runs", "POST", {
        projectId: String(formData.get("projectId") ?? ""),
        name: String(formData.get("name") ?? ""),
        status: String(formData.get("status") ?? "passed"),
        durationMs: Number(formData.get("durationMs") ?? 0),
        ref: String(formData.get("ref") ?? "main"),
        commitLabel: String(formData.get("commitLabel") ?? ""),
        triggeredBy: String(formData.get("triggeredBy") ?? "workshop"),
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the run");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" action={onSubmit}>
      <h2>Record a run from elsewhere</h2>
      <p className="muted">This only stores a result. To execute commands, start a build from a repository.</p>
      <label className="field">
        <span>Project</span>
        <select name="projectId" defaultValue={projects[0]?.id}>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Name</span>
        <input name="name" defaultValue="verify" required maxLength={80} />
      </label>
      <div className="grid grid-2">
        <label className="field">
          <span>Status</span>
          <select name="status" defaultValue="passed">
            <option value="passed">Passed</option>
            <option value="failed">Failed</option>
            <option value="running">Running</option>
            <option value="stopped">Stopped</option>
          </select>
        </label>
        <label className="field">
          <span>Duration, ms</span>
          <input name="durationMs" type="number" min={0} defaultValue={64000} />
        </label>
      </div>
      <div className="grid grid-2">
        <label className="field">
          <span>Ref</span>
          <input name="ref" defaultValue="main" />
        </label>
        <label className="field">
          <span>Commit</span>
          <input name="commitLabel" placeholder="c51e" />
        </label>
      </div>
      <label className="field">
        <span>Triggered by</span>
        <input name="triggeredBy" defaultValue="workshop" />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Record run"}
      </button>
    </form>
  );
}
