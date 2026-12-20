import { tmpdir } from "node:os";
import path from "node:path";

export function dataRoot(): string {
  const configured = process.env.GILDLINE_DATA_ROOT?.trim();
  if (configured) return configured;
  if (process.env.CURSOR_APP_ID?.trim()) return path.join(tmpdir(), "gildline");
  return path.join(process.cwd(), ".gildline");
}
