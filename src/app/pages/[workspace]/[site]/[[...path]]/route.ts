import { publishedSiteHeaders, readPublishedSite } from "@/lib/sites";

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspace: string; site: string; path?: string[] }> },
) {
  const params = await context.params;
  const file = await readPublishedSite(params.workspace, params.site, (params.path ?? []).join("/"));
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.body), {
    headers: publishedSiteHeaders(file.type),
  });
}
