"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project, ServiceHealth } from "@/lib/types";

export function GithubImportForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const imported = await sendJson<{ repositoryName: string }>("/api/github/import", "POST", {
        repository: String(form.get("repository") ?? ""),
      });
      router.push(`/repos/${imported.repositoryName}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The repository could not be imported");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>Import from GitHub</h2>
      <p className="muted">
        Copy a public repository, its issues, and its pull requests into this workshop. Gildline only reads from GitHub.
        A private repository needs a token kept on the server.
      </p>
      <label className="field">
        <span>Repository address</span>
        <input name="repository" required maxLength={200} placeholder="https://github.com/owner/repository" />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Importing…" : "Import repository"}
      </button>
    </form>
  );
}

export function ReleaseCheckButton({ deploymentId }: { deploymentId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function check() {
    setPending(true);
    setError("");
    try {
      await sendJson("/api/releases/check", "POST", { deploymentId });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The release check could not run");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <button className="btn secondary" type="button" disabled={pending} onClick={() => void check()}>
        {pending ? "Checking…" : "Check release health"}
      </button>
      {error ? <p className="error-text">{error}</p> : null}
    </div>
  );
}

export function StatusPageForm({
  project,
  services,
  initial,
}: {
  project: Project;
  services: ServiceHealth[];
  initial?: { title: string; slug: string; published: boolean; serviceIds: string[] };
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson("/api/status", "POST", {
        projectKey: project.key,
        title: String(form.get("title") ?? ""),
        slug: String(form.get("slug") ?? ""),
        published: form.get("published") === "on",
        serviceIds: form.getAll("serviceId").map(String),
      });
      setOk("Status page saved.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The status page could not be saved");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>{project.name}</h2>
      <label className="field">
        <span>Page title</span>
        <input name="title" required maxLength={80} defaultValue={initial?.title ?? `${project.name} status`} />
      </label>
      <label className="field">
        <span>Public name</span>
        <input name="slug" maxLength={40} defaultValue={initial?.slug ?? project.key.toLowerCase()} />
      </label>
      <fieldset className="stack">
        <legend className="muted">Services on the page</legend>
        {services.length === 0 ? <p className="muted">This project has no services yet.</p> : null}
        {services.map((service) => (
          <label key={service.id} className="row">
            <input
              type="checkbox"
              name="serviceId"
              value={service.id}
              defaultChecked={initial ? initial.serviceIds.includes(service.id) : true}
            />
            <span>{service.name}</span>
          </label>
        ))}
      </fieldset>
      <label className="row">
        <input type="checkbox" name="published" defaultChecked={initial?.published ?? false} />
        <span>Publish this page</span>
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <button className="btn" disabled={pending || services.length === 0} type="submit">
        {pending ? "Saving…" : "Save status page"}
      </button>
    </form>
  );
}
