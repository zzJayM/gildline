import { handleRouteError } from "@/lib/http";
import { resetSampleWorkshop } from "@/lib/store";

export async function POST() {
  try {
    await resetSampleWorkshop();
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
