import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { actorForGit, findWorkspaceBySlug, userBelongsToWorkspace } from "@/lib/accounts";
import { runWithActor } from "@/lib/actor";
import { enqueueBuild, getBuildDefinition } from "@/lib/builds";
import { gitBackendEnv, gitBodyDecision, gitPathAllowed } from "@/lib/git-http";
import { getRepository } from "@/lib/repos";
import { ready } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ workspace: string; repo: string; path?: string[] }> };

export async function GET(request: Request, context: RouteContext) {
  return handleGit(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return handleGit(request, context);
}

async function handleGit(request: Request, context: RouteContext): Promise<Response> {
  await ready();
  const params = await context.params;
  if (!gitPathAllowed(params.path)) return new Response("Path is not valid", { status: 400 });
  if (request.method === "POST") {
    const declared = gitBodyDecision(request.headers.get("content-length"));
    if (declared === "invalid") return new Response("Content-Length is not valid", { status: 400 });
    if (declared === "too-large") return new Response("Payload is too large", { status: 413 });
  }
  const repoName = params.repo.replace(/\.git$/, "");
  const actor = await authenticate(request);
  if (!actor) {
    return new Response("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Gildline"' },
    });
  }
  const workspace = await findWorkspaceBySlug(params.workspace);
  if (!workspace || !(await userBelongsToWorkspace(actor.userId, workspace.id))) {
    return new Response("Repository not found", { status: 404 });
  }
  const scoped = { ...actor, workspaceId: workspace.id, workspaceSlug: workspace.slug, workspaceName: workspace.name };
  return runWithActor(scoped, async () => {
    const repository = await getRepository(repoName);
    if (!repository) return new Response("Repository not found", { status: 404 });
    const { installRepoGuards } = await import("@/lib/protect");
    await installRepoGuards(repository);
    const suffix = (params.path ?? []).join("/");
    const url = new URL(request.url);
    const body = request.method === "POST" ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0);
    if (gitBodyDecision(null, body.length) === "too-large") return new Response("Payload is too large", { status: 413 });
    const cgi = await runHttpBackend({
      method: request.method,
      pathInfo: `/${workspace.id}/${repoName}.git${suffix ? `/${suffix}` : ""}`,
      query: url.searchParams.toString(),
      contentType: request.headers.get("content-type") ?? "",
      body,
      remoteUser: actor.email,
    });
    if (request.method === "POST" && suffix.includes("git-receive-pack") && cgi.status < 400) {
      const definition = await getBuildDefinition(repository.id);
      if (definition && repository.projectId) {
        try {
          await enqueueBuild({ repository, ref: repository.defaultBranch, triggeredBy: actor.email });
        } catch (error) {
          console.error(error);
        }
      }
    }
    return new Response(new Uint8Array(cgi.body), { status: cgi.status, headers: cgi.headers });
  });
}

async function authenticate(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("basic ")) return null;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 0) return null;
  return actorForGit(decoded.slice(0, split), decoded.slice(split + 1));
}

function runHttpBackend(input: {
  method: string;
  pathInfo: string;
  query: string;
  contentType: string;
  body: Buffer;
  remoteUser: string;
}): Promise<{ status: number; headers: Headers; body: Buffer }> {
  const projectRoot = path.join(process.env.GILDLINE_DATA_ROOT?.trim() || path.join(process.cwd(), ".gildline"), "repos");
  return mkdir(projectRoot, { recursive: true }).then(
    () =>
      new Promise((resolve, reject) => {
        const child = spawn("/usr/lib/git-core/git-http-backend", [], {
          env: gitBackendEnv({
            projectRoot,
            pathInfo: input.pathInfo,
            method: input.method,
            query: input.query,
            contentType: input.contentType,
            contentLength: input.body.length,
            remoteUser: input.remoteUser,
          }) as NodeJS.ProcessEnv,
          stdio: ["pipe", "pipe", "pipe"],
        });
        const chunks: Buffer[] = [];
        const errors: Buffer[] = [];
        child.stdout.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        child.stderr.on("data", (chunk) => errors.push(Buffer.from(chunk)));
        child.on("error", reject);
        child.on("close", () => {
          const raw = Buffer.concat(chunks);
          let split = raw.indexOf("\r\n\r\n");
          let sep = 4;
          if (split < 0) {
            split = raw.indexOf("\n\n");
            sep = 2;
          }
          const headerText = (split >= 0 ? raw.subarray(0, split) : raw).toString("utf8");
          const body = split >= 0 ? raw.subarray(split + sep) : Buffer.alloc(0);
          if (errors.length) console.error(Buffer.concat(errors).toString("utf8"));
          const headers = new Headers();
          let status = 200;
          for (const line of headerText.split(/\r?\n/)) {
            const idx = line.indexOf(":");
            if (idx < 0) continue;
            const key = line.slice(0, idx).trim();
            const value = line.slice(idx + 1).trim();
            if (key.toLowerCase() === "status") status = Number(value.split(" ")[0]) || 200;
            else headers.set(key, value);
          }
          resolve({ status, headers, body });
        });
        child.stdin.end(input.body);
      }),
  );
}
