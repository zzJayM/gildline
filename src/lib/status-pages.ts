import { currentActor, currentWorkspaceId } from "./actor";
import { findWorkspaceBySlug } from "./accounts";
import { bool, iso, newId, sql } from "./db";
import { listServices } from "./store";
import { InputError } from "./validate";

export type StatusPage = {
  id: string;
  projectId: string;
  slug: string;
  title: string;
  published: boolean;
  serviceIds: string[];
  updatedAt: string;
};

export type PublicStatusPage = {
  title: string;
  projectName: string;
  updatedAt: string;
  services: Array<{
    name: string;
    status: string;
    checkedAt: string;
  }>;
};

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!slug) throw new InputError("Choose a short name for the status page");
  return slug;
}

async function serviceIdsFor(pageId: string, workspaceId: string): Promise<string[]> {
  const rows = await sql<{ service_id: string }>(
    "select service_id from status_page_services where status_page_id = $1 and workspace_id = $2",
    [pageId, workspaceId],
  );
  return rows.map((row) => row.service_id);
}

export async function listStatusPages(): Promise<StatusPage[]> {
  const workspaceId = await currentWorkspaceId();
  const rows = await sql<Record<string, unknown>>(
    "select * from status_pages where workspace_id = $1 order by title",
    [workspaceId],
  );
  const pages: StatusPage[] = [];
  for (const row of rows) {
    pages.push({
      id: String(row.id),
      projectId: String(row.project_id),
      slug: String(row.slug),
      title: String(row.title),
      published: bool(row.published),
      serviceIds: await serviceIdsFor(String(row.id), workspaceId),
      updatedAt: iso(row.updated_at),
    });
  }
  return pages;
}

export async function saveStatusPage(input: {
  projectId: string;
  title: string;
  slug: string;
  published: boolean;
  serviceIds: string[];
}): Promise<StatusPage> {
  const actor = await currentActor();
  if (actor.role !== "owner") throw new InputError("Only a workshop owner can change a status page");
  const services = await listServices(input.projectId);
  const allowed = new Set(services.map((service) => service.id));
  const chosen = [...new Set(input.serviceIds)].filter((id) => allowed.has(id));
  if (chosen.length === 0) throw new InputError("Choose at least one service for the status page");
  const slug = slugify(input.slug || input.title);
  const existing = await sql<{ id: string; project_id: string }>(
    "select id, project_id from status_pages where workspace_id = $1 and slug = $2",
    [actor.workspaceId, slug],
  );
  if (existing[0] && existing[0].project_id !== input.projectId) {
    throw new InputError("That status page name is already used by another project");
  }
  const current = await sql<{ id: string }>(
    "select id from status_pages where workspace_id = $1 and project_id = $2",
    [actor.workspaceId, input.projectId],
  );
  const id = current[0]?.id ?? newId();
  const updatedAt = new Date().toISOString();
  if (current[0]) {
    await sql(
      "update status_pages set slug = $2, title = $3, published = $4, updated_at = $5 where id = $1 and workspace_id = $6",
      [id, slug, input.title, input.published, updatedAt, actor.workspaceId],
    );
  } else {
    await sql(
      `insert into status_pages (id, workspace_id, project_id, slug, title, published, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [id, actor.workspaceId, input.projectId, slug, input.title, input.published, updatedAt],
    );
  }
  await sql("delete from status_page_services where status_page_id = $1 and workspace_id = $2", [id, actor.workspaceId]);
  for (const serviceId of chosen) {
    await sql(
      "insert into status_page_services (status_page_id, service_id, workspace_id) values ($1,$2,$3)",
      [id, serviceId, actor.workspaceId],
    );
  }
  const pages = await listStatusPages();
  const saved = pages.find((page) => page.id === id);
  if (!saved) throw new Error("Status page was not stored");
  return saved;
}

export async function readPublicStatusPage(workspaceSlug: string, slug: string): Promise<PublicStatusPage | null> {
  const workspace = await findWorkspaceBySlug(workspaceSlug);
  if (!workspace) return null;
  const pages = await sql<Record<string, unknown>>(
    "select * from status_pages where workspace_id = $1 and slug = $2 and published = true",
    [workspace.id, slug],
  );
  const page = pages[0];
  if (!page) return null;
  const project = await sql<{ name: string }>("select name from projects where id = $1 and workspace_id = $2", [
    String(page.project_id),
    workspace.id,
  ]);
  const serviceIds = await serviceIdsFor(String(page.id), workspace.id);
  if (serviceIds.length === 0) return null;
  const placeholders = serviceIds.map((_, index) => `$${index + 2}`).join(", ");
  const services = await sql<Record<string, unknown>>(
    `select name, status, checked_at from services
     where workspace_id = $1 and id in (${placeholders})
     order by name`,
    [workspace.id, ...serviceIds],
  );
  return {
    title: String(page.title),
    projectName: project[0]?.name ?? "Service",
    updatedAt: iso(page.updated_at),
    services: services.map((service) => ({
      name: String(service.name),
      status: String(service.status),
      checkedAt: iso(service.checked_at),
    })),
  };
}
