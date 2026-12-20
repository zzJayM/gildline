import { handleRouteError, readJsonBody } from "@/lib/http";
import { createEnterpriseInquiry } from "@/lib/store";
import { optionalText, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const inquiry = await createEnterpriseInquiry({
      name: requireText(body.name, "Name", 80),
      organization: requireText(body.organization, "Organization", 120),
      replyAddress: optionalText(body.replyAddress, "Reply address", 120),
      message: requireText(body.message, "Message", 2000),
    });
    return Response.json(inquiry, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
