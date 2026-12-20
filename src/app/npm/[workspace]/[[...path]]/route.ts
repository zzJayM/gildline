import { actorForAccessToken, actorForUser, findWorkspaceBySlug, userBelongsToWorkspace } from "@/lib/accounts";
import { AuthError, runWithActor, type Actor } from "@/lib/actor";
import { handleRouteError } from "@/lib/http";
import { listPackages, packageMaxBytes, readPackage, storePackage } from "@/lib/packages";
import { loadActorFromRequest } from "@/lib/session";
import { ready } from "@/lib/store";
import { InputError } from "@/lib/validate";
import { createHash } from "node:crypto";

export async function GET(request: Request, context: { params: Promise<{ workspace: string; path?: string[] }> }) {
  try {
    const { workspace, path = [] } = await context.params;
    const actor = await registryActor(request, workspace);
    return await runWithActor(actor, async () => {
      const parsed = parsePackagePath(path);
      if (parsed.file) return tarballResponse(parsed.name, parsed.file);
      const document = await packument(request, workspace, parsed.name);
      if (!document) return new Response("Not found", { status: 404 });
      return Response.json(document);
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request, context: { params: Promise<{ workspace: string; path?: string[] }> }) {
  try {
    const { workspace, path = [] } = await context.params;
    const actor = await registryActor(request, workspace);
    const parsed = parsePackagePath(path);
    if (parsed.file) throw new InputError("Publish a package document, not a tarball path");
    const limit = packageMaxBytes() * 2;
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > limit) throw new InputError("That package document is too large");
    const text = await request.text();
    if (text.length > limit) throw new InputError("That package document is too large");
    const body = JSON.parse(text) as {
      versions?: Record<string, { version?: string }>;
      _attachments?: Record<string, { data?: string }>;
    };
    const version = Object.keys(body.versions ?? {})[0];
    const attachment = Object.values(body._attachments ?? {})[0];
    if (!version || !attachment?.data) throw new InputError("The package document needs a version and a tarball");
    const tarball = Buffer.from(attachment.data, "base64");
    const name = parsed.name.toLowerCase();
    const stored = await runWithActor(actor, () =>
      storePackage({
        name,
        version,
        kind: "package",
        filename: `${name.replace("/", "-")}-${version}.tgz`,
        body: tarball,
      }),
    );
    return Response.json({ ok: true, id: stored.id }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: "Request body must be JSON" }, { status: 400 });
    return handleRouteError(error);
  }
}

async function registryActor(request: Request, workspaceSlug: string): Promise<Actor> {
  await ready();
  const workspace = await findWorkspaceBySlug(workspaceSlug);
  if (!workspace) throw new InputError("Workshop not found");
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (token) {
    const actor = await actorForAccessToken(token, workspace.id);
    if (!actor) throw new AuthError("A workshop access token is required");
    return actor;
  }
  const session = await loadActorFromRequest();
  if (!session || !(await userBelongsToWorkspace(session.userId, workspace.id))) {
    throw new AuthError("A workshop access token is required");
  }
  return actorForUser(session.userId, workspace.id);
}

function parsePackagePath(path: string[]): { name: string; file: string | null } {
  if (path.length === 0) throw new InputError("Name a package");
  if (path.length === 1 && path[0].includes("/")) return parsePackagePath(path[0].split("/").filter(Boolean));
  if (path[0]?.startsWith("@") && path.length >= 2 && path[1] !== "-") {
    const name = `${path[0]}/${path[1]}`;
    if (path[2] === "-" && path[3]) return { name, file: path[3] };
    if (path.length === 2) return { name, file: null };
    throw new InputError("That package path is not valid");
  }
  if (path[1] === "-" && path[2]) return { name: path[0], file: path[2] };
  if (path.length === 1) return { name: path[0], file: null };
  throw new InputError("That package path is not valid");
}

async function packument(request: Request, workspace: string, name: string) {
  const storedName = name.toLowerCase();
  const packages = (await listPackages()).filter((item) => item.name === storedName && item.kind === "package");
  if (packages.length === 0) return null;
  const origin = new URL(request.url).origin;
  const versions: Record<string, unknown> = {};
  for (const item of packages) {
    const stored = await readPackage(item.id);
    const shasum = stored ? createHash("sha1").update(stored.body).digest("hex") : "";
    versions[item.version] = {
      name: storedName,
      version: item.version,
      dist: {
        tarball: `${origin}/npm/${workspace}/${storedName}/-/${item.filename}`,
        shasum,
      },
    };
  }
  const latest = packages[0]?.version;
  return { name: storedName, "dist-tags": { latest }, versions };
}

async function tarballResponse(name: string, file: string): Promise<Response> {
  const storedName = name.toLowerCase();
  const match = (await listPackages()).find((item) => item.name === storedName && item.filename === file);
  if (!match) return new Response("Not found", { status: 404 });
  const stored = await readPackage(match.id);
  if (!stored) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(stored.body), {
    headers: { "content-type": "application/octet-stream" },
  });
}
