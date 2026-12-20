"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";

export function EnterpriseForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await sendJson("/api/inquiries", "POST", {
        name: String(formData.get("name") ?? ""),
        organization: String(formData.get("organization") ?? ""),
        replyAddress: String(formData.get("replyAddress") ?? ""),
        message: String(formData.get("message") ?? ""),
      });
      setOk("Inquiry saved in this workshop for the owner to read. Nothing was emailed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the inquiry");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" action={onSubmit}>
      <h2>Enterprise inquiry</h2>
      <p className="muted">
        Contact us about a larger workshop. This form saves the request in Gildline. It does not send email.
      </p>
      <label className="field">
        <span>Name</span>
        <input name="name" required maxLength={80} />
      </label>
      <label className="field">
        <span>Organization</span>
        <input name="organization" required maxLength={120} />
      </label>
      <label className="field">
        <span>Reply address, if you want one kept with the inquiry</span>
        <input name="replyAddress" maxLength={120} />
      </label>
      <label className="field">
        <span>Message</span>
        <textarea name="message" required maxLength={2000} />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Saving…" : "Contact us"}
      </button>
    </form>
  );
}
