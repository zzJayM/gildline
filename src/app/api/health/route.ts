import { ready } from "@/lib/store";

export async function GET() {
  await ready();
  return Response.json({ ok: true, name: "gildline" });
}
