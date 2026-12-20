import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { currentWorkspaceId } from "./actor";
import { dataRoot } from "./data-root";
import { iso, newId, sql } from "./db";
import { scanPackageArchive } from "./scan";
import { InputError } from "./validate";

export type StoredPackage = {
  id: string;
  name: string;
  version: string;
  kind: "package" | "image";
  filename: string;
  sizeBytes: number;
  digest: string;
  scanSummary: string;
  createdAt: string;
};

export function packageMaxBytes(): number {
  const megabytes = Number(process.env.GILDLINE_PACKAGE_MAX_MB ?? "100");
  const bounded = Number.isFinite(megabytes) ? Math.min(Math.max(megabytes, 1), 250) : 100;
  return Math.round(bounded * 1_000_000);
}

export async function listPackages(): Promise<StoredPackage[]> {
  const rows = await sql<Record<string, unknown>>(
    "select * from packages where workspace_id = $1 order by created_at desc",
    [await currentWorkspaceId()],
  );
  return rows.map(mapPackage);
}

export async function storePackage(input: {
  name: string;
  version: string;
  kind: "package" | "image";
  filename: string;
  body: Buffer;
}): Promise<StoredPackage> {
  const name = input.name.trim().toLowerCase();
  const version = input.version.trim();
  if (!/^(?:@[a-z0-9][a-z0-9._-]{0,40}\/)?[a-z0-9][a-z0-9._-]{0,80}$/.test(name)) {
    throw new InputError("Package name is not valid");
  }
  if (!version || version.length > 40) throw new InputError("Version is required");
  if (input.body.length === 0) throw new InputError("Choose a file to store");
  if (input.body.length > packageMaxBytes()) {
    throw new InputError(`That file is larger than ${Math.round(packageMaxBytes() / 1_000_000)} MB`);
  }
  const workspaceId = await currentWorkspaceId();
  const duplicate = await sql<{ id: string }>(
    "select id from packages where workspace_id = $1 and name = $2 and version = $3",
    [workspaceId, name, version],
  );
  if (duplicate[0]) throw new InputError("That package version is already stored");
  const id = newId();
  const digest = createHash("sha256").update(input.body).digest("hex");
  const dir = path.join(dataRoot(), "packages", workspaceId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, id), input.body);
  const createdAt = new Date().toISOString();
  try {
    await sql(
      `insert into packages (id, workspace_id, name, version, kind, filename, size_bytes, digest, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, workspaceId, name, version, input.kind, input.filename || `${name}-${version}`, input.body.length, digest, createdAt],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("duplicate") || message.includes("unique")) {
      throw new InputError("That package version is already stored");
    }
    throw error;
  }
  const scan = await scanPackageArchive({ kind: input.kind, name, body: input.body });
  await sql("update packages set scan_summary = $2 where id = $1", [id, scan.summary]);
  return {
    id,
    name,
    version,
    kind: input.kind,
    filename: input.filename,
    sizeBytes: input.body.length,
    digest,
    scanSummary: scan.summary,
    createdAt,
  };
}

export async function readPackage(id: string): Promise<{ meta: StoredPackage; body: Buffer } | null> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>("select * from packages where workspace_id = $1 and id = $2", [workspaceId, id]);
  if (!rows[0]) return null;
  const body = await readFile(path.join(dataRoot(), "packages", workspaceId, id));
  return { meta: mapPackage(rows[0]), body };
}

function mapPackage(row: Record<string, unknown>): StoredPackage {
  return {
    id: String(row.id),
    name: String(row.name),
    version: String(row.version),
    kind: row.kind === "image" ? "image" : "package",
    filename: String(row.filename),
    sizeBytes: Number(row.size_bytes),
    digest: String(row.digest),
    scanSummary: String(row.scan_summary ?? ""),
    createdAt: iso(row.created_at),
  };
}
