import { AuthError } from "./actor";
import { RateLimitError } from "./rate-limit";
import { InputError } from "./validate";

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export async function readJsonBody(request: Request, maxBytes = 512_000): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) throw new InputError("Payload is too large");
  if (!text.trim()) throw new InputError("Request body is required");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InputError("Request body must be JSON");
  }
}

export function handleRouteError(error: unknown): Response {
  if (error instanceof InputError) return jsonError(error.message, error.status);
  if (error instanceof AuthError) return jsonError(error.message, error.status);
  if (error instanceof RateLimitError) return jsonError(error.message, error.status);
  console.error(error);
  return jsonError("Something went wrong", 500);
}
