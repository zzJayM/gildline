import { currentActor } from "@/lib/actor";
import { sql } from "@/lib/db";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { addIssueNote } from "@/lib/store";
import { requireText } from "@/lib/validate";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const actor = await currentActor();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    await sql(
      `insert into people (id, name, role, workspace_id) values ($1,$2,$3,$4)
       on conflict (id) do update set name = excluded.name`,
      [actor.userId, actor.name, actor.role, actor.workspaceId],
    );
    const note = await addIssueNote(id, requireText(body.body, "Note", 2000), actor.userId);
    return Response.json(note, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
