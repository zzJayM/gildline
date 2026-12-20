"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project, ServiceHealth } from "@/lib/types";

export function ImportForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setOk("");
    try {
      const result = await sendJson<{ events: number; metrics: number; runs: number; deployments: number }>(
        "/api/import",
        "POST",
        { text },
      );
      setOk(
        `Imported ${result.events} ${result.events === 1 ? "event" : "events"}, ${result.metrics} ${result.metrics === 1 ? "metric" : "metrics"}, ${result.runs} ${result.runs === 1 ? "run" : "runs"}, and ${result.deployments} ${result.deployments === 1 ? "deployment" : "deployments"}.`,
      );
      setText("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import that data");
    } finally {
      setPending(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setText(await file.text());
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>Import JSON or CSV</h2>
      <p className="muted">
        Paste a JSON packet with events, metrics, runs, or deployments. CSV works for events with the columns project,
        level, message, source, recordedAt.
      </p>
      <label className="field">
        <span>File</span>
        <input type="file" accept=".json,.csv,text/csv,application/json" onChange={(event) => void onFile(event.target.files?.[0])} />
      </label>
      <label className="field">
        <span>Payload</span>
        <textarea value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Importing…" : "Import"}
      </button>
    </form>
  );
}

export function MetricForm({ projects, services }: { projects: Project[]; services: ServiceHealth[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const projectServices = services.filter((service) => service.projectId === projectId);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await sendJson("/api/metrics", "POST", {
        projectId,
        serviceId: String(formData.get("serviceId") ?? "") || null,
        name: String(formData.get("name") ?? ""),
        value: Number(formData.get("value") ?? 0),
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the metric");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" action={onSubmit}>
      <h2>Add a metric</h2>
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
        <span>Service</span>
        <select name="serviceId" defaultValue="">
          <option value="">None</option>
          {projectServices.map((service) => (
            <option key={service.id} value={service.id}>
              {service.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Name</span>
        <input name="name" defaultValue="latency_ms" required />
      </label>
      <label className="field">
        <span>Value</span>
        <input name="value" type="number" step="0.001" defaultValue={120} />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Add metric"}
      </button>
    </form>
  );
}

export function ResetSampleButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function reset() {
    if (!window.confirm("Replace the current workshop with the sample data?")) return;
    setPending(true);
    setError("");
    try {
      await sendJson("/api/workspace/reset", "POST");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore the sample workshop");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="card stack">
      <h2>Sample workshop</h2>
      <p className="muted">Restore the Marrow &amp; Co. sample data. This replaces the current workshop.</p>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn secondary" disabled={pending} type="button" onClick={() => void reset()}>
        {pending ? "Restoring…" : "Restore sample data"}
      </button>
    </div>
  );
}
