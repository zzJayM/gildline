"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";

export function ProjectForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const project = await sendJson<{ key: string }>("/api/projects", "POST", {
        key: String(formData.get("key") ?? ""),
        name: String(formData.get("name") ?? ""),
        summary: String(formData.get("summary") ?? ""),
      });
      router.push(`/projects/${project.key}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the project");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>New project</h2>
      <label className="field">
        <span>Key</span>
        <input name="key" placeholder="ATLAS" required maxLength={12} />
      </label>
      <label className="field">
        <span>Name</span>
        <input name="name" required maxLength={80} />
      </label>
      <label className="field">
        <span>Summary</span>
        <textarea name="summary" required maxLength={280} />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Create project"}
      </button>
    </form>
  );
}
