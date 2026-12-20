"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";

export function MemberForm({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await sendJson("/api/members", "POST", {
        email: String(form.get("email") ?? ""),
        role: String(form.get("role") ?? "member"),
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that member");
    } finally {
      setPending(false);
    }
  }

  if (!canManage) {
    return <p className="muted">Only a workshop owner can add members.</p>;
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>Add a member</h2>
      <p className="muted">The person needs a Gildline account first. Members can open this workshop and its repositories.</p>
      <label className="field">
        <span>Email</span>
        <input name="email" type="email" required />
      </label>
      <label className="field">
        <span>Role</span>
        <select name="role" defaultValue="member">
          <option value="member">Member</option>
          <option value="owner">Owner</option>
        </select>
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Adding…" : "Add member"}
      </button>
    </form>
  );
}

export function TokenForm({ tokens }: { tokens: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    setToken("");
    try {
      const created = await sendJson<{ token: string }>("/api/members", "POST", {
        tokenName: String(form.get("tokenName") ?? ""),
      });
      setToken(created.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a token");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void onSubmit(event)}>
      <h2>Git access token</h2>
      <p className="muted">Use a token as the Git password if you do not want to type your account password.</p>
      <label className="field">
        <span>Token name</span>
        <input name="tokenName" required maxLength={80} defaultValue="laptop" />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      {token ? (
        <p className="ok-text">
          Token, shown once: <code>{token}</code>
        </p>
      ) : null}
      <button className="btn secondary" disabled={pending} type="submit">
        {pending ? "Creating…" : "Create token"}
      </button>
      {tokens.map((item) => (
        <button
          key={item.id}
          className="btn secondary"
          type="button"
          onClick={() => {
            void sendJson("/api/members", "DELETE", { tokenId: item.id })
              .then(() => router.refresh())
              .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not revoke that token"));
          }}
        >
          Revoke {item.name}
        </button>
      ))}
    </form>
  );
}
