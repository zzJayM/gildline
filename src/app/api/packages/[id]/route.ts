import { handleRouteError } from "@/lib/http";
import { readPackage } from "@/lib/packages";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const stored = await readPackage(id);
    if (!stored) return new Response("Not found", { status: 404 });
    const filename = stored.meta.filename.replace(/[^A-Za-z0-9._-]+/g, "_") || "package";
    return new Response(new Uint8Array(stored.body), {
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
