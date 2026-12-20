import { handleRouteError } from "@/lib/http";
import { evaluateAlerts, ready } from "@/lib/store";

export async function POST() {
  try {
    await ready();
    const firings = await evaluateAlerts();
    return Response.json({ firings });
  } catch (error) {
    return handleRouteError(error);
  }
}
