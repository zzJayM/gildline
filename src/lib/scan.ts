import { currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { assertGitRef, assertRepoPath } from "./git-ref";
import { getRepositoryById, repoDiskPath, runGit } from "./repos";
import { queryVulnerabilities, vulnerabilityDatabaseEnabled, type DependencyQuery } from "./vulns";
import { InputError } from "./validate";

const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: "private key", pattern: /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/ },
  { name: "cloud access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "source host token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: "chat token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "assigned secret", pattern: /(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*['"][^'"]{8,}['"]/i },
];

const ADVISORIES: Array<{ name: string; below: string; note: string }> = [
  { name: "lodash", below: "4.17.21", note: "Known prototype pollution in older lodash releases." },
  { name: "minimist", below: "1.2.6", note: "Known prototype pollution in older minimist releases." },
  { name: "axios", below: "0.21.2", note: "Known server-side request issue in older axios releases." },
  { name: "node-fetch", below: "2.6.7", note: "Known redirect issue in older node-fetch releases." },
  { name: "express", below: "4.19.2", note: "Known open redirect and body parsing issues in older Express releases." },
];

export type ScanFinding = {
  id: string;
  kind: string;
  severity: string;
  path: string;
  line: number | null;
  message: string;
};

export type ScanRun = {
  id: string;
  repositoryId: string;
  ref: string;
  status: string;
  summary: string;
  checks: string;
  startedAt: string;
  finishedAt: string | null;
  findings: ScanFinding[];
};

export async function scanRepository(repositoryId: string, ref: string): Promise<ScanRun> {
  const repo = await getRepositoryById(repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const safeRef = assertGitRef(ref);
  const workspaceId = await currentWorkspaceId();
  const id = newId();
  const startedAt = new Date().toISOString();
  await sql(
    `insert into scan_runs (id, workspace_id, repository_id, ref, status, summary, checks, started_at, finished_at)
     values ($1,$2,$3,$4,'running','','',$5,null)`,
    [id, workspaceId, repo.id, safeRef, startedAt],
  );

  const checks: string[] = [];
  const findings: Array<Omit<ScanFinding, "id">> = [];
  const dependencyFiles: Array<{ path: string; body: string }> = [];
  const disk = repoDiskPath(repo.workspaceId, repo.name);
  let files: string[] = [];
  try {
    const listed = await runGit([
      "--git-dir",
      disk,
      "ls-tree",
      "-r",
      "--name-only",
      "--end-of-options",
      safeRef,
    ]);
    files = listed
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .flatMap((file) => {
        try {
          return [assertRepoPath(file)];
        } catch {
          return [];
        }
      });
    checks.push(`Read ${files.length} files from ${safeRef}.`);
  } catch {
    checks.push(`Could not read ${safeRef}. The scan did not inspect repository files.`);
    return finishScan(id, workspaceId, "failed", "The scan did not run because the ref could not be read.", checks, []);
  }

  for (const file of files.slice(0, 400)) {
    let body = "";
    try {
      body = await runGit(["--git-dir", disk, "show", "--end-of-options", `${safeRef}:${file}`]);
    } catch {
      continue;
    }
    if (body.includes("\u0000") || body.length > 200_000) continue;
    const lines = body.split("\n");
    lines.forEach((line, index) => {
      for (const rule of SECRET_PATTERNS) {
        if (rule.pattern.test(line)) {
          findings.push({
            kind: "secret",
            severity: "high",
            path: file,
            line: index + 1,
            message: `Possible ${rule.name} committed in this file.`,
          });
        }
      }
      if (/\beval\s*\(/.test(line) || /child_process/.test(line)) {
        findings.push({
          kind: "code",
          severity: "medium",
          path: file,
          line: index + 1,
          message: "This line uses a pattern that can run unexpected code. Review it before release.",
        });
      }
    });
    if (file === "Dockerfile" || file.endsWith("/Dockerfile")) {
      if (/^FROM\s+\S+:latest\s*$/m.test(body) || /^FROM\s+\S+\s*$/m.test(body)) {
        findings.push({
          kind: "image",
          severity: "medium",
          path: file,
          line: null,
          message: "The image build does not pin a base image version.",
        });
      }
      if (!/^USER\s+\S+/m.test(body)) {
        findings.push({
          kind: "image",
          severity: "low",
          path: file,
          line: null,
          message: "The image build never switches away from the root user.",
        });
      }
    }
    if (file.endsWith("package.json") || file.endsWith("package-lock.json")) {
      dependencyFiles.push({ path: file, body });
    }
  }
  const dependency = await dependencyFindings(dependencyFiles);
  findings.push(...dependency.findings);
  checks.push("Secret patterns, a small code-pattern list, Dockerfiles, and dependency versions were checked.");
  checks.push(dependency.note);
  checks.push("Stored container archives are scanned separately when an image package is uploaded. This repository scan does not run a container runtime.");

  const summary =
    findings.length === 0
      ? "The checks that ran found no matching problems. Checks that did not run are listed with the scan."
      : `${findings.length} finding${findings.length === 1 ? "" : "s"} from the checks that ran.`;
  return finishScan(id, workspaceId, "finished", summary, checks, findings);
}

export async function scanPackageArchive(input: {
  kind: string;
  name: string;
  body: Buffer;
}): Promise<{ findings: ScanFinding[]; summary: string }> {
  if (input.kind !== "image") {
    return { findings: [], summary: "Package files are stored without an image scan." };
  }
  const files = archiveTexts(input.body);
  const findings: ScanFinding[] = [];
  for (const file of files) {
    for (const rule of SECRET_PATTERNS) {
      if (rule.pattern.test(file.text)) {
        findings.push({
          id: newId(),
          kind: "image",
          severity: "high",
          path: file.path,
          line: null,
          message: `Possible ${rule.name} inside the stored image archive.`,
        });
      }
    }
    if (file.path === "Dockerfile" || file.path.endsWith("/Dockerfile")) {
      if (/^FROM\s+\S+:latest\s*$/m.test(file.text) || /^FROM\s+\S+\s*$/m.test(file.text)) {
        findings.push({
          id: newId(),
          kind: "image",
          severity: "medium",
          path: file.path,
          line: null,
          message: "The image build does not pin a base image version.",
        });
      }
    }
  }
  const checks =
    "The stored archive was read for secret patterns and Dockerfiles. Image layers were not started, and a live vulnerability database was not queried.";
  const summary =
    findings.length === 0
      ? `The image checks that ran found no matching problems. ${checks}`
      : `${findings.length} image finding${findings.length === 1 ? "" : "s"}. ${checks}`;
  return { findings, summary };
}

function archiveTexts(body: Buffer): Array<{ path: string; text: string }> {
  if (body.length >= 512 && body.subarray(257, 262).toString("utf8") === "ustar") {
    const files: Array<{ path: string; text: string }> = [];
    let offset = 0;
    while (offset + 512 <= body.length) {
      const header = body.subarray(offset, offset + 512);
      if (header.every((byte) => byte === 0)) break;
      const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
      const size = Number.parseInt(header.subarray(124, 136).toString("utf8").replace(/\0.*$/, "").trim(), 8) || 0;
      const content = body.subarray(offset + 512, offset + 512 + size);
      if (name && content.length <= 200_000 && !content.includes(0)) {
        files.push({ path: name, text: content.toString("utf8") });
      }
      offset += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
  }
  if (body.includes(0)) return [];
  return [{ path: "archive", text: body.toString("utf8") }];
}

export async function latestScan(repositoryId: string): Promise<ScanRun | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from scan_runs where workspace_id = $1 and repository_id = $2 order by started_at desc limit 1",
    [workspaceId, repositoryId],
  );
  if (!rows[0]) return null;
  return loadScan(rows[0]);
}

async function dependencyFindings(
  files: Array<{ path: string; body: string }>,
): Promise<{ findings: Array<Omit<ScanFinding, "id">>; note: string }> {
  const packages = collectDependencies(files);
  const findings: Array<Omit<ScanFinding, "id">> = [];
  if (vulnerabilityDatabaseEnabled()) {
    try {
      const hits = await queryVulnerabilities(packages.queries);
      for (const hit of hits) {
        findings.push({
          kind: "dependency",
          severity: "high",
          path: packages.pathFor(hit.name, hit.version),
          line: null,
          message: `${hit.name}@${hit.version}: ${hit.id}. ${hit.summary}`,
        });
      }
      return {
        findings,
        note: `The vulnerability database was queried for ${packages.queries.length} npm package${packages.queries.length === 1 ? "" : "s"}.`,
      };
    } catch {
      findings.push(...bundledFindings(packages));
      return {
        findings,
        note: "The live vulnerability database could not be reached. Dependency results use the advisory list bundled with Gildline.",
      };
    }
  }
  findings.push(...bundledFindings(packages));
  return {
    findings,
    note: "A live vulnerability database was not queried. Dependency results use the advisory list bundled with Gildline.",
  };
}

function collectDependencies(files: Array<{ path: string; body: string }>): {
  queries: DependencyQuery[];
  pathFor: (name: string, version: string) => string;
} {
  const found = new Map<string, { name: string; version: string; path: string }>();
  const lockedNames = new Set<string>();
  const remember = (name: string, version: string, filePath: string) => {
    const key = `${name}@${version}`;
    if (!name || !version || found.has(key)) return;
    found.set(key, { name, version, path: filePath });
  };

  for (const file of files.filter((item) => item.path.endsWith("package-lock.json"))) {
    try {
      const parsed = JSON.parse(file.body) as {
        packages?: Record<string, { version?: string }>;
        dependencies?: Record<string, LockDependency>;
      };
      for (const [key, value] of Object.entries(parsed.packages ?? {})) {
        const name = lockfilePackageName(key);
        if (name && value.version) {
          remember(name, value.version, file.path);
          lockedNames.add(name);
        }
      }
      collectLockDependencies(parsed.dependencies, file.path, remember, lockedNames);
    } catch {
      // A lockfile that cannot be parsed is skipped. The package.json check still runs.
    }
  }
  for (const file of files.filter((item) => item.path.endsWith("package.json"))) {
    try {
      const parsed = JSON.parse(file.body) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      for (const [name, spec] of Object.entries({ ...parsed.dependencies, ...parsed.devDependencies })) {
        if (lockedNames.has(name)) continue;
        const version = spec.replace(/^[^0-9]*/, "");
        if (/^\d+\.\d+\.\d+/.test(version)) remember(name, version, file.path);
      }
    } catch {
      // An unreadable package.json does not stop the rest of the scan.
    }
  }
  const queries = [...found.values()].slice(0, 200).map((item) => ({ name: item.name, version: item.version }));
  return {
    queries,
    pathFor: (name, version) => found.get(`${name}@${version}`)?.path ?? "package.json",
  };
}

type LockDependency = { version?: string; dependencies?: Record<string, LockDependency> };

function lockfilePackageName(key: string): string {
  const marker = "node_modules/";
  const index = key.lastIndexOf(marker);
  if (index === -1) return "";
  return key.slice(index + marker.length);
}

function collectLockDependencies(
  dependencies: Record<string, LockDependency> | undefined,
  filePath: string,
  remember: (name: string, version: string, filePath: string) => void,
  lockedNames: Set<string>,
): void {
  for (const [name, value] of Object.entries(dependencies ?? {})) {
    if (value.version) {
      remember(name, value.version, filePath);
      lockedNames.add(name);
    }
    collectLockDependencies(value.dependencies, filePath, remember, lockedNames);
  }
}

function bundledFindings(packages: {
  queries: DependencyQuery[];
  pathFor: (name: string, version: string) => string;
}): Array<Omit<ScanFinding, "id">> {
  const findings: Array<Omit<ScanFinding, "id">> = [];
  for (const item of packages.queries) {
    const advisory = ADVISORIES.find((entry) => entry.name === item.name);
    if (!advisory || compareSemver(item.version, advisory.below) >= 0) continue;
    findings.push({
      kind: "dependency",
      severity: "high",
      path: packages.pathFor(item.name, item.version),
      line: null,
      message: `${item.name}@${item.version}: ${advisory.note}`,
    });
  }
  return findings;
}

function compareSemver(left: string, right: string): number {
  const a = left.split(".").map((part) => Number(part) || 0);
  const b = right.split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  }
  return 0;
}

async function finishScan(
  id: string,
  workspaceId: string,
  status: string,
  summary: string,
  checks: string[],
  findings: Array<Omit<ScanFinding, "id">>,
): Promise<ScanRun> {
  const finishedAt = new Date().toISOString();
  await sql("update scan_runs set status = $2, summary = $3, checks = $4, finished_at = $5 where id = $1", [
    id,
    status,
    summary,
    checks.join("\n"),
    finishedAt,
  ]);
  for (const finding of findings) {
    await sql(
      `insert into scan_findings (id, workspace_id, scan_id, kind, severity, path, line, message)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [newId(), workspaceId, id, finding.kind, finding.severity, finding.path, finding.line, finding.message],
    );
  }
  const rows = await sql<Record<string, unknown>>("select * from scan_runs where id = $1", [id]);
  return loadScan(rows[0]);
}

async function loadScan(row: Record<string, unknown>): Promise<ScanRun> {
  const findings = await sql<Record<string, unknown>>(
    "select * from scan_findings where scan_id = $1 order by severity, path",
    [row.id],
  );
  return {
    id: String(row.id),
    repositoryId: String(row.repository_id),
    ref: String(row.ref),
    status: String(row.status),
    summary: String(row.summary),
    checks: String(row.checks),
    startedAt: iso(row.started_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
    findings: findings.map((finding) => ({
      id: String(finding.id),
      kind: String(finding.kind),
      severity: String(finding.severity),
      path: String(finding.path),
      line: finding.line == null ? null : Number(finding.line),
      message: String(finding.message),
    })),
  };
}
