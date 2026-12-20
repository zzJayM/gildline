"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import { alertKindLabel } from "@/lib/format";
import { ALERT_KINDS, type AlertRule, type Project } from "@/lib/types";

export function AlertRuleForm({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setPending(true);
    setError("");
    try {
      await sendJson("/api/alerts", "POST", {
        name: String(formData.get("name") ?? ""),
        kind: String(formData.get("kind") ?? "failed_runs"),
        projectId: String(formData.get("projectId") ?? "") || null,
        threshold: Number(formData.get("threshold") ?? 1),
        windowMinutes: Number(formData.get("windowMinutes") ?? 60),
      });
      form.reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the rule");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>New rule</h2>
      <label className="field">
        <span>Name</span>
        <input name="name" required maxLength={80} />
      </label>
      <label className="field">
        <span>Kind</span>
        <select name="kind" defaultValue="failed_runs">
          {ALERT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {alertKindLabel(kind)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Project</span>
        <select name="projectId" defaultValue="">
          <option value="">Whole workshop</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-2">
        <label className="field">
          <span>Threshold</span>
          <input name="threshold" type="number" step="0.1" defaultValue={2} />
        </label>
        <label className="field">
          <span>Window, minutes</span>
          <input name="windowMinutes" type="number" min={5} defaultValue={60} />
        </label>
      </div>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Add rule"}
      </button>
    </form>
  );
}

export function AlertRuleToggle({ rule }: { rule: AlertRule }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function toggle() {
    setPending(true);
    try {
      await sendJson(`/api/alerts/${rule.id}`, "PATCH", { enabled: !rule.enabled });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <button className="btn secondary" disabled={pending} type="button" onClick={() => void toggle()}>
      {rule.enabled ? "Pause" : "Enable"}
    </button>
  );
}

export function EvaluateButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function evaluate() {
    setPending(true);
    try {
      await sendJson("/api/alerts/evaluate", "POST");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <button className="btn" disabled={pending} type="button" onClick={() => void evaluate()}>
      {pending ? "Checking…" : "Check rules now"}
    </button>
  );
}
