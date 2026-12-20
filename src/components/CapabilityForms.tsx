"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client";

function useAction() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [pending, setPending] = useState(false);
  async function run(action: () => Promise<void>, done: string) {
    setPending(true);
    setError("");
    setOk("");
    try {
      await action();
      setOk(done);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setPending(false);
    }
  }
  return { error, ok, pending, run };
}

export function LineCommentForm({ reviewId, path, line }: { reviewId: string; path: string; line: number }) {
  const { error, pending, run } = useAction();
  const [body, setBody] = useState("");
  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await sendJson(`/api/reviews/${reviewId}/comments`, "POST", { path, line, body });
          setBody("");
        }, "Comment saved.");
      }}
    >
      <input
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder={`Comment on line ${line}`}
        aria-label={`Comment on line ${line}`}
      />
      <button className="btn secondary" disabled={pending} type="submit">
        Comment
      </button>
      {error ? <span className="error-text">{error}</span> : null}
    </form>
  );
}

export function BranchRuleForm({ repositoryId }: { repositoryId: string }) {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/repos/rules", "POST", {
            repositoryId,
            branch: data.get("branch"),
            protectPushes: data.get("protect") === "on",
            requiredApprovals: Number(data.get("approvals") || 1),
          });
        }, "Branch rule saved.");
      }}
    >
      <label className="field">
        <span>Branch</span>
        <input name="branch" defaultValue="main" />
      </label>
      <label className="field">
        <span>Approvals required before merge</span>
        <input name="approvals" type="number" min={0} max={10} defaultValue={1} />
      </label>
      <label className="row">
        <input name="protect" type="checkbox" defaultChecked />
        <span>Stop direct pushes to this branch</span>
      </label>
      <button className="btn" disabled={pending} type="submit">
        Save rule
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function ScanButton({ repositoryId, refName }: { repositoryId: string; refName: string }) {
  const { error, ok, pending, run } = useAction();
  return (
    <div className="stack">
      <button
        className="btn"
        disabled={pending}
        type="button"
        onClick={() => void run(async () => {
          await sendJson("/api/scans", "POST", { repositoryId, ref: refName });
        }, "Scan finished.")}
      >
        Scan this branch
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </div>
  );
}

export function DeployForm({ runs }: { runs: Array<{ id: string; label: string }> }) {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/deployments", "POST", { runId: data.get("runId"), environment: data.get("environment") });
        }, "Deployment recorded.");
      }}
    >
      <label className="field">
        <span>Passed build</span>
        <select name="runId">
          {runs.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Environment</span>
        <select name="environment" defaultValue="test">
          <option value="test">Test</option>
          <option value="live">Live</option>
        </select>
      </label>
      <button className="btn" disabled={pending || runs.length === 0} type="submit">
        Deploy
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function PackageForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void fetch("/api/packages", { method: "POST", body: data })
          .then(async (response) => {
            const body = (await response.json()) as { error?: string };
            if (!response.ok) throw new Error(body.error || "Upload failed");
            form.reset();
            router.refresh();
          })
          .catch((err: unknown) => setError(err instanceof Error ? err.message : "Upload failed"));
      }}
    >
      <label className="field">
        <span>Name</span>
        <input name="name" required />
      </label>
      <label className="field">
        <span>Version</span>
        <input name="version" required />
      </label>
      <label className="field">
        <span>Kind</span>
        <select name="kind" defaultValue="package">
          <option value="package">Package</option>
          <option value="image">Container image archive</option>
        </select>
      </label>
      <label className="field">
        <span>File</span>
        <input name="file" type="file" required />
      </label>
      <button className="btn" type="submit">
        Store
      </button>
      {error ? <p className="error-text">{error}</p> : null}
    </form>
  );
}

export function SiteForm({ repositories }: { repositories: Array<{ id: string; name: string }> }) {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/sites", "POST", {
            repositoryId: data.get("repositoryId"),
            name: data.get("name"),
            branch: data.get("branch"),
            folder: data.get("folder"),
            publish: data.get("publish") === "on",
          });
        }, "Site saved.");
      }}
    >
      <label className="field">
        <span>Repository</span>
        <select name="repositoryId">
          {repositories.map((repo) => (
            <option key={repo.id} value={repo.id}>
              {repo.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Site name</span>
        <input name="name" required />
      </label>
      <label className="field">
        <span>Branch</span>
        <input name="branch" defaultValue="main" />
      </label>
      <label className="field">
        <span>Folder</span>
        <input name="folder" placeholder="Leave blank for the repository root" />
      </label>
      <label className="row">
        <input name="publish" type="checkbox" defaultChecked />
        <span>Publish the files now</span>
      </label>
      <button className="btn" disabled={pending} type="submit">
        Save site
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function SourceForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/sources", "POST", {
            name: data.get("name"),
            kind: data.get("kind"),
            endpoint: data.get("endpoint"),
            secret: data.get("secret"),
            databaseName: data.get("databaseName"),
            username: data.get("username"),
          });
        }, "Source saved.");
      }}
    >
      <label className="field">
        <span>Name</span>
        <input name="name" required />
      </label>
      <label className="field">
        <span>Kind</span>
        <select name="kind" defaultValue="prometheus">
          <option value="prometheus">Prometheus</option>
          <option value="postgres">PostgreSQL</option>
          <option value="cloud">Cloud HTTP source</option>
        </select>
      </label>
      <label className="field">
        <span>Address or host</span>
        <input name="endpoint" />
      </label>
      <label className="field">
        <span>Database</span>
        <input name="databaseName" />
      </label>
      <label className="field">
        <span>User</span>
        <input name="username" />
      </label>
      <label className="field">
        <span>Password or token</span>
        <input name="secret" type="password" />
      </label>
      <button className="btn" disabled={pending} type="submit">
        Save source
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function ExploreForm() {
  const [query, setQuery] = useState("metrics latency_ms last 7d");
  const [result, setResult] = useState<{ title: string; columns: string[]; rows: string[][]; note: string } | null>(null);
  const [error, setError] = useState("");
  return (
    <div className="stack">
      <label className="field">
        <span>Query</span>
        <textarea value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <button
        className="btn"
        type="button"
        onClick={() => {
          setError("");
          void sendJson<{ title: string; columns: string[]; rows: string[][]; note: string }>("/api/explore", "POST", { query })
            .then(setResult)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : "Query failed"));
        }}
      >
        Run query
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {result ? (
        <div>
          <h2>{result.title}</h2>
          {result.note ? <p className="muted">{result.note}</p> : null}
          <table className="table">
            <thead>
              <tr>
                {result.columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export function ChannelForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/alerts/channels", "POST", {
            kind: data.get("kind"),
            label: data.get("label"),
            destination: data.get("destination"),
            secret: data.get("secret"),
          });
        }, "Channel saved.");
      }}
    >
      <label className="field">
        <span>Kind</span>
        <select name="kind" defaultValue="email">
          <option value="email">Email</option>
          <option value="slack">Slack</option>
          <option value="pagerduty">PagerDuty</option>
        </select>
      </label>
      <label className="field">
        <span>Label</span>
        <input name="label" required />
      </label>
      <label className="field">
        <span>Address or webhook</span>
        <input name="destination" />
      </label>
      <label className="field">
        <span>Token or routing key</span>
        <input name="secret" type="password" />
      </label>
      <button className="btn" disabled={pending} type="submit">
        Save channel
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function BoardForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/boards", "POST", {
            name: data.get("name"),
            folder: data.get("folder"),
            visibility: data.get("visibility"),
            query: data.get("query"),
          });
        }, "Dashboard saved.");
      }}
    >
      <label className="field">
        <span>Name</span>
        <input name="name" required />
      </label>
      <label className="field">
        <span>Folder</span>
        <input name="folder" />
      </label>
      <label className="field">
        <span>Who can open it</span>
        <select name="visibility" defaultValue="workshop">
          <option value="workshop">Everyone in the workshop</option>
          <option value="restricted">Only people given access</option>
        </select>
      </label>
      <label className="field">
        <span>First panel query</span>
        <input name="query" defaultValue="metrics latency_ms last 7d" />
      </label>
      <button className="btn" disabled={pending} type="submit">
        Save dashboard
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function ImportExampleForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          const kind = String(data.get("kind"));
          await sendJson("/api/boards/import", "POST", {
            kind,
            file: kind === "plugin" ? "error-watch.json" : data.get("file"),
          });
        }, "Imported.");
      }}
    >
      <label className="field">
        <span>Example</span>
        <select name="kind" defaultValue="dashboard">
          <option value="dashboard">Ready-made dashboard</option>
          <option value="plugin">Plugin</option>
        </select>
      </label>
      <label className="field">
        <span>File</span>
        <select name="file" defaultValue="service-health.json">
          <option value="service-health.json">service-health.json</option>
          <option value="error-watch.json">error-watch.json</option>
        </select>
      </label>
      <button className="btn secondary" disabled={pending} type="submit">
        Import
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function BoardGrantForm({
  dashboardId,
  members,
}: {
  dashboardId: string;
  members: Array<{ userId: string; name: string }>;
}) {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/boards/grant", "POST", {
            dashboardId,
            userId: data.get("userId"),
            access: data.get("access"),
          });
        }, "Access saved.");
      }}
    >
      <label className="field">
        <span>Person</span>
        <select name="userId">
          {members.map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Access</span>
        <select name="access" defaultValue="view">
          <option value="view">Can view</option>
          <option value="edit">Can edit</option>
        </select>
      </label>
      <button className="btn secondary" disabled={pending || members.length === 0} type="submit">
        Save access
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function SshKeyForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          await sendJson("/api/ssh-keys", "POST", { name: data.get("name"), publicKey: data.get("publicKey") });
        }, "SSH key saved.");
      }}
    >
      <label className="field">
        <span>Key name</span>
        <input name="name" required />
      </label>
      <label className="field">
        <span>Public key</span>
        <textarea name="publicKey" required />
      </label>
      <button className="btn" disabled={pending} type="submit">
        Add SSH key
      </button>
      {error ? <p className="error-text">{error}</p> : null}
      {ok ? <p className="ok-text">{ok}</p> : null}
    </form>
  );
}

export function TraceForm() {
  const { error, ok, pending, run } = useAction();
  return (
    <button
      className="btn secondary"
      disabled={pending}
      type="button"
      onClick={() =>
        void run(async () => {
          const now = Date.now();
          await sendJson("/api/traces", "POST", {
            traceId: `manual-${now}`,
            spans: [
              { spanId: "1", service: "checkout-web", name: "POST /pay", startedAt: new Date(now).toISOString(), durationMs: 40 },
              {
                spanId: "2",
                parentSpanId: "1",
                service: "payment-bridge",
                name: "charge",
                startedAt: new Date(now + 8).toISOString(),
                durationMs: 18,
              },
            ],
          });
        }, "Trace stored.")
      }
    >
      {error || ok ? error || ok : "Record a sample request path"}
    </button>
  );
}
