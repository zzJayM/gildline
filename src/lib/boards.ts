import { readFile } from "node:fs/promises";
import path from "node:path";
import { currentActor, currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { InputError } from "./validate";

export type BoardFolder = { id: string; name: string };
export type Board = {
  id: string;
  folderId: string | null;
  name: string;
  definition: BoardDefinition;
  visibility: "workshop" | "restricted";
  canEdit: boolean;
  updatedAt: string;
};

export type BoardDefinition = {
  format: "gildline.dashboard.v1";
  panels: Array<{ title: string; query: string }>;
};

export async function listFolders(): Promise<BoardFolder[]> {
  const rows = await sql<Record<string, unknown>>("select id, name from dashboard_folders where workspace_id = $1 order by name", [
    await currentWorkspaceId(),
  ]);
  return rows.map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function createFolder(name: string): Promise<BoardFolder> {
  const folder = { id: newId(), name };
  await sql("insert into dashboard_folders (id, workspace_id, name, created_at) values ($1,$2,$3,$4)", [
    folder.id,
    await currentWorkspaceId(),
    name,
    new Date().toISOString(),
  ]);
  return folder;
}

export async function listBoards(): Promise<Board[]> {
  const actor = await currentActor();
  const rows = await sql<Record<string, unknown>>("select * from dashboards where workspace_id = $1 order by name", [
    actor.workspaceId,
  ]);
  const boards: Board[] = [];
  for (const row of rows) {
    const board = await mapBoard(row, actor.userId, actor.role);
    if (board) boards.push(board);
  }
  return boards;
}

export async function getBoard(id: string): Promise<Board | null> {
  const actor = await currentActor();
  const rows = await sql<Record<string, unknown>>("select * from dashboards where workspace_id = $1 and id = $2", [
    actor.workspaceId,
    id,
  ]);
  if (!rows[0]) return null;
  return mapBoard(rows[0], actor.userId, actor.role);
}

export async function saveBoard(input: {
  id?: string;
  folderId: string | null;
  name: string;
  definition: BoardDefinition;
  visibility: "workshop" | "restricted";
}): Promise<Board> {
  const actor = await currentActor();
  if (input.definition.format !== "gildline.dashboard.v1" || !Array.isArray(input.definition.panels)) {
    throw new InputError("Dashboard files must use the Gildline dashboard format");
  }
  const now = new Date().toISOString();
  if (input.id) {
    const current = await getBoard(input.id);
    if (!current) throw new InputError("Dashboard not found");
    if (!current.canEdit) throw new InputError("You can view this dashboard but not change it");
    await sql(
      "update dashboards set folder_id = $2, name = $3, definition = $4, visibility = $5, updated_at = $6 where id = $1",
      [input.id, input.folderId, input.name, JSON.stringify(input.definition), input.visibility, now],
    );
    const saved = await getBoard(input.id);
    if (!saved) throw new Error("Dashboard was not stored");
    return saved;
  }
  const id = newId();
  await sql(
    `insert into dashboards (id, workspace_id, folder_id, name, definition, visibility, created_by, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, actor.workspaceId, input.folderId, input.name, JSON.stringify(input.definition), input.visibility, actor.userId, now, now],
  );
  const saved = await getBoard(id);
  if (!saved) throw new Error("Dashboard was not stored");
  return saved;
}

export async function listBoardGrants(dashboardId: string): Promise<Array<{ userId: string; access: string }>> {
  const rows = await sql<{ user_id: string; access: string }>(
    "select user_id, access from dashboard_grants where dashboard_id = $1 and workspace_id = $2",
    [dashboardId, await currentWorkspaceId()],
  );
  return rows.map((row) => ({ userId: row.user_id, access: row.access }));
}

export async function grantBoard(dashboardId: string, userId: string, access: "view" | "edit"): Promise<void> {
  const actor = await currentActor();
  if (actor.role !== "owner") throw new InputError("Only a workshop owner can change dashboard access");
  const board = await getBoard(dashboardId);
  if (!board) throw new InputError("Dashboard not found");
  const member = await sql<{ user_id: string }>(
    "select user_id from workspace_members where workspace_id = $1 and user_id = $2",
    [actor.workspaceId, userId],
  );
  if (!member[0]) throw new InputError("That person is not in this workshop");
  await sql(
    `insert into dashboard_grants (dashboard_id, user_id, workspace_id, access) values ($1,$2,$3,$4)
     on conflict (dashboard_id, user_id) do update set access = excluded.access`,
    [dashboardId, userId, actor.workspaceId, access],
  );
}

export async function importExample(kind: "dashboard" | "plugin", fileName: string): Promise<string> {
  const safe = path.basename(fileName);
  const folder = kind === "dashboard" ? "dashboards" : "plugins";
  const raw = await readFile(path.join(process.cwd(), "examples", folder, safe), "utf8");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (kind === "dashboard") {
    const board = await saveBoard({
      folderId: null,
      name: String(parsed.name ?? safe),
      definition: parsed.definition as BoardDefinition,
      visibility: "workshop",
    });
    return board.id;
  }
  if (parsed.format !== "gildline.plugin.v1") throw new InputError("Plugin files must use the Gildline plugin format");
  const actor = await currentActor();
  await sql(
    `insert into installed_plugins (id, workspace_id, plugin_id, name, version, manifest, installed_at)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (workspace_id, plugin_id) do update set version = excluded.version, manifest = excluded.manifest`,
    [newId(), actor.workspaceId, String(parsed.id), String(parsed.name), String(parsed.version), raw, new Date().toISOString()],
  );
  const dashboard = parsed.dashboard as { name?: string; definition?: BoardDefinition } | undefined;
  if (dashboard?.definition) {
    await saveBoard({
      folderId: null,
      name: String(dashboard.name ?? parsed.name ?? safe),
      definition: dashboard.definition,
      visibility: "workshop",
    });
  }
  return String(parsed.id);
}

export async function listPlugins(): Promise<Array<{ pluginId: string; name: string; version: string }>> {
  const rows = await sql<Record<string, unknown>>(
    "select plugin_id, name, version from installed_plugins where workspace_id = $1 order by name",
    [await currentWorkspaceId()],
  );
  return rows.map((row) => ({ pluginId: String(row.plugin_id), name: String(row.name), version: String(row.version) }));
}

async function mapBoard(row: Record<string, unknown>, userId: string, role: string): Promise<Board | null> {
  const visibility = row.visibility === "restricted" ? "restricted" : "workshop";
  const grants = await sql<{ access: string }>(
    "select access from dashboard_grants where dashboard_id = $1 and user_id = $2",
    [row.id, userId],
  );
  const grant = grants[0]?.access;
  if (visibility === "restricted" && role !== "owner" && !grant && String(row.created_by) !== userId) return null;
  const canEdit = role === "owner" || grant === "edit" || String(row.created_by) === userId;
  return {
    id: String(row.id),
    folderId: row.folder_id ? String(row.folder_id) : null,
    name: String(row.name),
    definition: JSON.parse(String(row.definition)) as BoardDefinition,
    visibility,
    canEdit,
    updatedAt: iso(row.updated_at),
  };
}
