"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { Project, ServiceHealth } from "@/lib/types";

export function LogForm({ projects, services }: { projects: Project[]; services: ServiceHealth[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);
  const projectServices = services.filter((service) => service.projectId === projectId);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson("/api/events", "POST", {
        projectId,
        serviceId: String(formData.get("serviceId") ?? "") || null,
        level: String(formData.get("level") ?? "info"),
        message: String(formData.get("message") ?? ""),
        source: String(formData.get("source") ?? "workshop"),
      });
      setOk("Log added. Clear filters if it does not appear in the current list.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the log");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" action={onSubmit}>
      <h2>Add a log</h2>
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
        <span>Level</span>
        <select name="level" defaultValue="info">
          <option value="debug">Debug</option>
          <option value="info">Info</option>
          <option value="warn">Warn</option>
          <option value="error">Error</option>
        </select>
      </label>
      <label className="field">
        <span>Message</span>
        <textarea name="message" required maxLength={2000} />
      </label>
      <label className="field">
        <span>Source</span>
        <input name="source" defaultValue="workshop" />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Add log"}
      </button>
    </form>
  );
}
