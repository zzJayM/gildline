import { currentActor } from "@/lib/actor";
import { listAccessTokens, listMembers } from "@/lib/accounts";
import { SshKeyForm } from "@/components/CapabilityForms";
import { MemberForm, TokenForm } from "@/components/MemberForms";
import { listSshKeys } from "@/lib/ssh-keys";
import { formatWhen } from "@/lib/format";

export default async function MembersPage() {
  const actor = await currentActor();
  const [members, tokens, keys] = await Promise.all([
    listMembers(actor.workspaceId),
    listAccessTokens(actor.userId),
    listSshKeys(actor.userId),
  ]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Members</h1>
          <p>
            {actor.workspaceName} is visible only to people who belong to it. You are signed in as {actor.email}.
          </p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>People</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.userId}>
                  <td>{member.name}</td>
                  <td>{member.email}</td>
                  <td>{member.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 style={{ marginTop: 18 }}>Your Git tokens</h2>
          {tokens.length === 0 ? <p className="muted">No tokens yet.</p> : null}
          {tokens.map((token) => (
            <p key={token.id} className="muted">
              {token.name} · created {formatWhen(token.createdAt)}
              {token.lastUsedAt ? ` · last used ${formatWhen(token.lastUsedAt)}` : ""}
            </p>
          ))}
        </article>
        <div className="stack">
          <MemberForm canManage={actor.role === "owner"} />
          <TokenForm tokens={tokens.map((token) => ({ id: token.id, name: token.name }))} />
          <article className="card">
            <h2>SSH keys</h2>
            {keys.length === 0 ? <p className="muted">No SSH keys yet.</p> : null}
            {keys.map((key) => (
              <p key={key.id} className="muted">
                {key.name} · {key.fingerprint}
              </p>
            ))}
            <SshKeyForm />
          </article>
        </div>
      </div>
    </>
  );
}
