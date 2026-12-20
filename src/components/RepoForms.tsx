"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project } from "@/lib/types";

export function RepoCreateForm({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const repo = await sendJson<{ name: string }>("/api/repos", "POST", {
        name: String(form.get("name") ?? ""),
        summary: String(form.get("summary") ?? ""),
        projectKey: String(form.get("projectKey") ?? ""),
      });
      router.push(`/repos/${repo.name}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the repository");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>New repository</h2>
      <label className="field">
        <span>Name</span>
        <input name="name" required maxLength={64} placeholder="harbor" />
      </label>
      <label className="field">
        <span>Summary</span>
        <input name="summary" maxLength={280} />
      </label>
      <label className="field">
        <span>Project</span>
        <select name="projectKey" defaultValue={projects[0]?.key ?? ""}>
          <option value="">No project yet</option>
          {projects.map((project) => (
            <option key={project.id} value={project.key}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Creating…" : "Create repository"}
      </button>
    </form>
  );
}

export function BuildForm({ repoName, defaultSteps }: { repoName: string; defaultSteps: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(start: boolean, form: HTMLFormElement) {
    const data = new FormData(form);
    setPending(true);
    setError("");
    setOk("");
    try {
      const result = await sendJson<{ runId?: string }>(`/api/repos/${repoName}/build`, "POST", {
        steps: String(data.get("steps") ?? ""),
        timeoutSeconds: Number(data.get("timeoutSeconds") ?? 60),
        allowNetwork: data.get("allowNetwork") === "on",
        start,
        ref: String(data.get("ref") ?? "main"),
      });
      setOk(start ? "Build started. Open Runs to watch the live output." : "Build steps saved.");
      if (result.runId) router.push(`/runs/${result.runId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the build");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="card stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false, event.currentTarget);
      }}
    >
      <h2>Build steps</h2>
      <p className="muted">Each line is a command. Gildline runs them in an isolated sandbox and keeps the output.</p>
      <label className="field">
        <span>Steps</span>
        <textarea name="steps" defaultValue={defaultSteps} required />
      </label>
      <label className="field">
        <span>Ref</span>
        <input name="ref" defaultValue="main" />
      </label>
      <label className="field">
        <span>Timeout, seconds</span>
        <input name="timeoutSeconds" type="number" min={10} max={300} defaultValue={60} />
      </label>
      <label className="row">
        <input name="allowNetwork" type="checkbox" />
        <span>Allow network inside the sandbox</span>
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <div className="row">
        <button className="btn secondary" disabled={pending} type="submit">
          Save steps
        </button>
        <button
          className="btn"
          disabled={pending}
          type="button"
          onClick={(event) => {
            const form = event.currentTarget.form;
            if (form) void submit(true, form);
          }}
        >
          Start build
        </button>
      </div>
    </form>
  );
}
