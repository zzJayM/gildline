import { handleRouteError } from "@/lib/http";
import { packageMaxBytes, storePackage } from "@/lib/packages";
import { InputError } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > packageMaxBytes() + 1_000_000) {
      throw new InputError(`That file is larger than ${Math.round(packageMaxBytes() / 1_000_000)} MB`);
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new InputError("Choose a file to store");
    if (file.size > packageMaxBytes()) {
      throw new InputError(`That file is larger than ${Math.round(packageMaxBytes() / 1_000_000)} MB`);
    }
    const kind = form.get("kind") === "image" ? "image" : "package";
    const stored = await storePackage({
      name: String(form.get("name") ?? ""),
      version: String(form.get("version") ?? ""),
      kind,
      filename: file.name,
      body: Buffer.from(await file.arrayBuffer()),
    });
    return Response.json(stored);
  } catch (error) {
    return handleRouteError(error);
  }
}
