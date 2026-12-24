import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { currentWorkspaceId } from "./actor";
import { readContainedFile } from "./contained-file";
import { dataRoot } from "./data-root";
import { iso, newId, sql } from "./db";
import { assertGitBranch, assertRepoPath, gitTreeSpec } from "./git-ref";
import { getRepositoryById, readBlobBytes, repoDiskPath, runGit } from "./repos";
import { isInside } from "./safe-path";
import { InputError } from "./validate";

export const MAX_PUBLISH_FILES = 400;
export const MAX_PUBLISH_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_PUBLISH_TOTAL_BYTES = 20 * 1024 * 1024;

export type Site = {
  id: string;
  repositoryId: string;
  name: string;
  branch: string;
  folder: string;
  published: boolean;
  updatedAt: string;
};

export function siteRoot(workspaceId: string, name: string): string {
  return path.join(dataRoot(), "pages", workspaceId, name);
}

export async function listSites(): Promise<Site[]> {
  const rows = await sql<Record<string, unknown>>("select * from sites where workspace_id = $1 order by name", [
    await currentWorkspaceId(),
  ]);
  return rows.map(mapSite);
}

export async function saveSite(input: { repositoryId: string; name: string; branch: string; folder: string }): Promise<Site> {
  const repo = await getRepositoryById(input.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const name = input.name.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) throw new InputError("Site name is not valid");
  const branch = assertGitBranch(input.branch);
  const folder = assertRepoPath(input.folder, "Folder");
  const workspaceId = await currentWorkspaceId();
  const existing = await sql<{ id: string }>("select id from sites where workspace_id = $1 and name = $2", [workspaceId, name]);
  const id = existing[0]?.id ?? newId();
  const now = new Date().toISOString();
  if (existing[0]) {
    await sql("update sites set repository_id = $2, branch = $3, folder = $4, updated_at = $5 where id = $1", [
      id,
      repo.id,
      branch,
      folder,
      now,
    ]);
  } else {
    await sql(
      `insert into sites (id, workspace_id, repository_id, name, branch, folder, published, updated_at)
       values ($1,$2,$3,$4,$5,$6,false,$7)`,
      [id, workspaceId, repo.id, name, branch, folder, now],
    );
  }
  return { id, repositoryId: repo.id, name, branch, folder, published: false, updatedAt: now };
}

export async function publishSite(id: string): Promise<Site> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>("select * from sites where workspace_id = $1 and id = $2", [workspaceId, id]);
  if (!rows[0]) throw new InputError("Site not found");
  const site = mapSite(rows[0]);
  const repo = await getRepositoryById(site.repositoryId);
  if (!repo) throw new InputError("Repository not found");
  const branch = assertGitBranch(site.branch);
  const folder = assertRepoPath(site.folder, "Folder");
  const disk = repoDiskPath(repo.workspaceId, repo.name);
  const listed = await runGit([
    "--git-dir",
    disk,
    "ls-tree",
    "-r",
    "--name-only",
    "--end-of-options",
    gitTreeSpec(branch, folder),
  ]).catch(() => "");
  const files = listed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((file) => assertRepoPath(file, "Published file"));
  if (files.length === 0) throw new InputError("That branch and folder have no files to publish");
  if (files.length > MAX_PUBLISH_FILES) throw new InputError("That site has too many files to publish");
  const root = siteRoot(workspaceId, site.name);
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  let totalBytes = 0;
  try {
    for (const file of files) {
      const repoPath = folder ? `${folder}/${file}` : file;
      const body = await readBlobBytes(repo, branch, repoPath, MAX_PUBLISH_FILE_BYTES);
      totalBytes += body.length;
      if (totalBytes > MAX_PUBLISH_TOTAL_BYTES) throw new InputError("That site is too large to publish");
      const target = path.join(root, file);
      if (!isInside(root, target)) throw new InputError("A published file path is not valid");
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, body);
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  const now = new Date().toISOString();
  await sql("update sites set published = true, updated_at = $2 where id = $1", [site.id, now]);
  return { ...site, published: true, updatedAt: now };
}

export async function readPublishedSite(slug: string, name: string, filePath: string): Promise<{ body: Buffer; type: string } | null> {
  const workspaces = await sql<{ id: string }>("select id from workspaces where slug = $1", [slug]);
  if (!workspaces[0]) return null;
  const sites = await sql<{ published: boolean }>(
    "select published from sites where workspace_id = $1 and name = $2",
    [workspaces[0].id, name],
  );
  if (!sites[0]?.published) return null;
  const file = await readContainedFile(siteRoot(workspaces[0].id, name), filePath);
  if (!file) return null;
  return { body: file.body, type: siteContentType(file.file) };
}

export async function publishedFileCount(workspaceId: string, name: string): Promise<number> {
  try {
    const entries = await readdir(siteRoot(workspaceId, name));
    return entries.length;
  } catch {
    return 0;
  }
}

export const PUBLISHED_SITE_CSP =
  "sandbox; default-src 'none'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function publishedSiteHeaders(type: string): Record<string, string> {
  return {
    "content-type": type,
    "x-content-type-options": "nosniff",
    "content-security-policy": PUBLISHED_SITE_CSP,
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
  };
}

function siteContentType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".ico")) return "image/x-icon";
  if (lower.endsWith(".woff2")) return "font/woff2";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function mapSite(row: Record<string, unknown>): Site {
  return {
    id: String(row.id),
    repositoryId: String(row.repository_id),
    name: String(row.name),
    branch: String(row.branch),
    folder: String(row.folder ?? ""),
    published: row.published === true || row.published === "t" || row.published === "true",
    updatedAt: iso(row.updated_at),
  };
}
