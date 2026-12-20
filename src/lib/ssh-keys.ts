import { createHash } from "node:crypto";
import { iso, newId, sql } from "./db";
import { InputError } from "./validate";

export async function listSshKeys(userId: string) {
  const rows = await sql<Record<string, unknown>>(
    "select id, name, fingerprint, created_at from ssh_keys where user_id = $1 order by created_at desc",
    [userId],
  );
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    fingerprint: String(row.fingerprint),
    createdAt: iso(row.created_at),
  }));
}

export async function addSshKey(userId: string, name: string, publicKey: string) {
  const trimmed = publicKey.trim();
  if (!/^(ssh-(?:rsa|ed25519)|ecdsa-sha2-\S+)\s+\S+/.test(trimmed)) {
    throw new InputError("Paste an OpenSSH public key");
  }
  const fingerprint = createHash("sha256").update(trimmed).digest("hex").slice(0, 16);
  const id = newId();
  await sql(
    "insert into ssh_keys (id, user_id, name, public_key, fingerprint, created_at) values ($1,$2,$3,$4,$5,$6)",
    [id, userId, name, trimmed, fingerprint, new Date().toISOString()],
  );
  return { id, fingerprint };
}

export async function userForPublicKey(keyBlob: Buffer): Promise<string | null> {
  const rows = await sql<{ user_id: string; public_key: string }>("select user_id, public_key from ssh_keys");
  for (const row of rows) {
    const parts = row.public_key.trim().split(/\s+/);
    if (parts[1] && Buffer.from(parts[1], "base64").equals(keyBlob)) return row.user_id;
  }
  return null;
}
