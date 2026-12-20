import { addMember, createAccessToken, listMembers, revokeAccessToken } from "@/lib/accounts";
import { currentActor } from "@/lib/actor";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { requireEnum, requireText } from "@/lib/validate";

export async function GET() {
  try {
    const actor = await currentActor();
    return Response.json(await listMembers(actor.workspaceId));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await currentActor();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    if (body.tokenName) {
      const created = await createAccessToken(actor.userId, requireText(body.tokenName, "Token name", 80));
      return Response.json(created, { status: 201 });
    }
    await addMember(actor, requireText(body.email, "Email", 120), requireEnum(body.role ?? "member", ["owner", "member"] as const, "Role"));
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await currentActor();
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    await revokeAccessToken(actor.userId, requireText(body.tokenId, "Token", 80));
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
