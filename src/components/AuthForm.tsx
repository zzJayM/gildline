"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";
import { safeNextPath } from "@/lib/redirect";

export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await sendJson(mode === "sign-up" ? "/api/auth/sign-up" : "/api/auth/sign-in", "POST", {
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      });
      router.push(safeNextPath(params.get("next")));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not continue");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack auth-card" onSubmit={(event) => void onSubmit(event)}>
      <h1>{mode === "sign-up" ? "Create an account" : "Sign in"}</h1>
      <p className="muted">
        {mode === "sign-up"
          ? "A new account starts a private workshop and a 7-day trial."
          : "Use your Gildline account to open the workshops you belong to."}
      </p>
      {mode === "sign-up" ? (
        <label className="field">
          <span>Name</span>
          <input name="name" required maxLength={80} />
        </label>
      ) : null}
      <label className="field">
        <span>Email</span>
        <input name="email" type="email" required maxLength={120} />
      </label>
      <label className="field">
        <span>Password</span>
        <input name="password" type="password" required minLength={8} maxLength={200} />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Working…" : mode === "sign-up" ? "Create account" : "Sign in"}
      </button>
      <p className="muted">
        {mode === "sign-up" ? (
          <>
            Already have an account? <Link href={`/sign-in${nextQuery}`}>Sign in</Link>
          </>
        ) : (
          <>
            Need an account? <Link href={`/sign-up${nextQuery}`}>Create one</Link>
          </>
        )}
      </p>
    </form>
  );
}
