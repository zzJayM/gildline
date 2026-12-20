"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import type { ReviewStatus } from "@/lib/types";

const ACTIONS: { status: ReviewStatus; label: string }[] = [
  { status: "approved", label: "Approve" },
  { status: "changes_requested", label: "Ask for changes" },
  { status: "landed", label: "Mark landed" },
  { status: "closed", label: "Close" },
  { status: "open", label: "Reopen" },
];

export function ReviewActions({ id, status }: { id: string; status: ReviewStatus }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function setStatus(next: ReviewStatus) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson(`/api/reviews/${id}`, "PATCH", { status: next });
      setOk("Review updated.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the review");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="row">
        {ACTIONS.filter((action) => action.status !== status).map((action) => (
          <button
            key={action.status}
            className={action.status === "approved" || action.status === "landed" ? "btn" : "btn secondary"}
            disabled={pending}
            type="button"
            onClick={() => void setStatus(action.status)}
          >
            {action.label}
          </button>
        ))}
      </div>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </div>
  );
}
