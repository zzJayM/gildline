import { createFolder, saveBoard } from "@/lib/boards";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { optionalText, requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const folderName = optionalText(body.folder, "Folder", 80);
    const folder = folderName ? await createFolder(folderName) : null;
    const board = await saveBoard({
      folderId: folder?.id ?? null,
      name: requireText(body.name, "Name", 80),
      visibility: requireEnum(body.visibility ?? "workshop", ["workshop", "restricted"] as const, "Visibility"),
      definition: {
        format: "gildline.dashboard.v1",
        panels: [{ title: "Query", query: requireText(body.query, "Query", 200) }],
      },
    });
    return Response.json(board);
  } catch (error) {
    return handleRouteError(error);
  }
}
