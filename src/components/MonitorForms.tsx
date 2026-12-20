"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project } from "@/lib/types";

export function MonitorCreateForm({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [kind, setKind] = useState<"http" | "agent">("http");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setToken("");
    try {
      const created = await sendJson<{ token?: string }>("/api/monitors", "POST", {
        projectKey: String(form.get("projectKey") ?? ""),
        name: String(form.get("name") ?? ""),
        kind,
        url: String(form.get("url") ?? ""),
      });
      if (created.token) setToken(created.token);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the monitor");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>New monitor</h2>
      <label className="field">
        <span>Name</span>
        <input name="name" required maxLength={80} placeholder="checkout-web" />
      </label>
      <label className="field">
        <span>Project</span>
        <select name="projectKey" defaultValue={projects[0]?.key ?? ""}>
          {projects.map((project) => (
            <option key={project.id} value={project.key}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Kind</span>
        <select value={kind} onChange={(event) => setKind(event.target.value === "agent" ? "agent" : "http")}>
          <option value="http">HTTP health check</option>
          <option value="agent">Server agent</option>
        </select>
      </label>
      {kind === "http" ? (
        <label className="field">
          <span>URL</span>
          <input name="url" required placeholder="https://example.com/health" />
        </label>
      ) : (
        <p className="muted">Gildline will give you a token for the small agent after you save this monitor.</p>
      )}
      {error ? <p className="error-text">{error}</p> : null}
      {token ? (
        <p className="ok-text">
          Agent token, shown once: <code>{token}</code>
        </p>
      ) : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Create monitor"}
      </button>
    </form>
  );
}

export function CheckNowButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setPending(true);
    setError("");
    try {
      await sendJson("/api/monitors/check", "POST");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run checks");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <button className="btn secondary" disabled={pending} type="button" onClick={() => void run()}>
        {pending ? "Checking…" : "Run HTTP checks now"}
      </button>
      {error ? <p className="error-text">{error}</p> : null}
    </div>
  );
}
