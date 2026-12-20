import { handleRouteError, readJsonBody } from "@/lib/http";
import { saveSource } from "@/lib/sources";
import { optionalText, requireEnum, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const source = await saveSource({
      name: requireText(body.name, "Name", 40),
      kind: requireEnum(body.kind, ["prometheus", "postgres", "cloud"] as const, "Kind"),
      endpoint: optionalText(body.endpoint, "Address", 300),
      secret: optionalText(body.secret, "Secret", 300),
      databaseName: optionalText(body.databaseName, "Database", 80),
      username: optionalText(body.username, "User", 80),
    });
    return Response.json(source);
  } catch (error) {
    return handleRouteError(error);
  }
}
