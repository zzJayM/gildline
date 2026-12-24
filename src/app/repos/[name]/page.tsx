import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BranchRuleForm, ScanButton } from "@/components/CapabilityForms";
import { BuildForm } from "@/components/RepoForms";
import { currentActor } from "@/lib/actor";
import { getBuildDefinition } from "@/lib/builds";
import { listBranchRules } from "@/lib/protect";
import { assertGitRef, assertRepoPath } from "@/lib/git-ref";
import { getRepository, listBranches, listCommits, listTree, objectKind, readBlob } from "@/lib/repos";
import { latestScan } from "@/lib/scan";
import { sshPort } from "@/lib/ssh-git";
import { listProjects } from "@/lib/store";

export default async function RepoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ ref?: string; path?: string }>;
}) {
  const { name } = await params;
  const query = await searchParams;
  const repo = await getRepository(name);
  if (!repo) notFound();
  const actor = await currentActor();
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") || headerList.get("host") || "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") || "http";
  const cloneUrl = `${proto}://${host}/git/${actor.workspaceSlug}/${repo.name}.git`;
  const branches = await listBranches(repo);
  let ref = query.ref || (branches.includes(repo.defaultBranch) ? repo.defaultBranch : branches[0]) || repo.defaultBranch;
  let treePath = query.path ?? "";
  try {
    ref = assertGitRef(ref);
    treePath = assertRepoPath(treePath);
  } catch {
    notFound();
  }
  const kind = treePath && branches.length ? await objectKind(repo, ref, treePath) : treePath ? null : "tree";
  const [commits, entries, definition, projects, rules, scan] = await Promise.all([
    listCommits(repo, branches.length ? ref : "HEAD"),
    branches.length && kind !== "blob" ? listTree(repo, ref, treePath) : Promise.resolve([]),
    getBuildDefinition(repo.id),
    listProjects(),
    listBranchRules(repo.id),
    latestScan(repo.id),
  ]);
  const project = projects.find((item) => item.id === repo.projectId);
  let blob = "";
  if (kind === "blob") {
    try {
      blob = await readBlob(repo, ref, treePath);
    } catch {
      blob = "";
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/repos">Repositories</Link> / {repo.name}
          </p>
          <h1>{repo.name}</h1>
          <p>{repo.summary || "A Git repository hosted by this workshop."}</p>
          {project ? (
            <p>
              Connected to <Link href={`/projects/${project.key}`}>{project.name}</Link>
            </p>
          ) : (
            <p className="muted">Connect this repository to a project before starting a build.</p>
          )}
        </div>
      </header>
      <article className="card stack">
        <h2>Clone</h2>
        <p>
          <code>{`git clone ${cloneUrl}`}</code>
        </p>
        <p className="muted">
          Git asks for your account email and password, or an access token as the password. If the email contains @,
          write it as %40 in the clone URL, or use a token from Members.
        </p>
        <p>
          SSH: <code>{`ssh://git@127.0.0.1:${sshPort()}/${actor.workspaceSlug}/${repo.name}.git`}</code>
        </p>
        <p className="muted">SSH accepts your account password or a public key saved on Members.</p>
      </article>
      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Branch rules</h2>
          {rules.length === 0 ? <p className="muted">No branch is protected yet.</p> : null}
          {rules.map((rule) => (
            <p key={rule.id}>
              {rule.branch}: {rule.protectPushes ? "direct pushes blocked" : "pushes allowed"} · {rule.requiredApprovals} approvals
            </p>
          ))}
          <BranchRuleForm repositoryId={repo.id} />
        </article>
        <article className="card stack">
          <h2>Security scan</h2>
          <ScanButton repositoryId={repo.id} refName={ref} />
          {scan ? (
            <>
              <p>{scan.summary}</p>
              <pre className="log-block">{scan.checks}</pre>
              {scan.findings.map((finding) => (
                <p key={finding.id}>
                  {finding.severity} · {finding.path}
                  {finding.line ? `:${finding.line}` : ""} · {finding.message}
                </p>
              ))}
            </>
          ) : (
            <p className="muted">No scan has run for this repository yet.</p>
          )}
        </article>
      </section>
      <section className="grid grid-2" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Branches</h2>
          {branches.length === 0 ? <p className="muted">No commits yet. Push a branch to get started.</p> : null}
          {branches.map((branch) => (
            <Link key={branch} className="commit-row" href={`/repos/${repo.name}?ref=${encodeURIComponent(branch)}`}>
              {branch}
            </Link>
          ))}
          <h2 style={{ marginTop: 16 }}>Files</h2>
          {treePath ? <p className="muted">{treePath}</p> : null}
          {entries.map((entry) => {
            const nextPath = treePath ? `${treePath}/${entry.name}` : entry.name;
            return (
              <Link
                key={entry.hash + entry.name}
                className="repo-tree"
                href={`/repos/${repo.name}?ref=${encodeURIComponent(ref)}&path=${encodeURIComponent(nextPath)}`}
              >
                {entry.type === "tree" ? `${entry.name}/` : entry.name}
              </Link>
            );
          })}
          {blob ? <pre className="log-block">{blob}</pre> : null}
        </article>
        <article className="card">
          <h2>Commits</h2>
          {commits.length === 0 ? <p className="muted">No commit history yet.</p> : null}
          {commits.map((commit) => (
            <div key={commit.hash} className="commit-row">
              <strong>{commit.subject}</strong>
              <div className="muted">
                {commit.shortHash} · {commit.author}
              </div>
            </div>
          ))}
        </article>
      </section>
      <div style={{ marginTop: 16 }}>
        <BuildForm repoName={repo.name} defaultSteps={definition?.steps ?? "echo building\nls"} />
      </div>
    </>
  );
}
