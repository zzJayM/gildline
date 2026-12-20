import { AsyncLocalStorage } from "node:async_hooks";

export type ActorRole = "owner" | "member";

export type Actor = {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  role: ActorRole;
};

export class AuthError extends Error {
  status = 401;
}

const storage = new AsyncLocalStorage<Actor>();
const state = globalThis as unknown as { gildlineFallbackActor?: Actor | null };

export function runWithActor<T>(actor: Actor, fn: () => Promise<T>): Promise<T> {
  return storage.run(actor, fn);
}

export function setFallbackActor(actor: Actor | null): void {
  state.gildlineFallbackActor = actor;
}

export function peekActor(): Actor | null {
  return storage.getStore() ?? state.gildlineFallbackActor ?? null;
}

export async function currentActor(): Promise<Actor> {
  const existing = peekActor();
  if (existing) return existing;
  const { loadActorFromRequest } = await import("./session");
  const actor = await loadActorFromRequest();
  if (!actor) throw new AuthError("Sign in required");
  return actor;
}

export async function currentWorkspaceId(): Promise<string> {
  return (await currentActor()).workspaceId;
}
