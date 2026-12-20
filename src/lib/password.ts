import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(secret, salt, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  const parsed = readHash(parts);
  if (!parsed) return false;
  const derived = await scrypt(secret, parsed.salt, { N: parsed.n, r: parsed.r, p: parsed.p });
  const expected = Buffer.from(parsed.hash, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

export function newToken(): string {
  return randomBytes(32).toString("hex");
}

export function digestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function scrypt(secret: string, salt: string, options: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(secret, salt, KEY_LENGTH, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

function readHash(parts: string[]): { n: number; r: number; p: number; salt: string; hash: string } | null {
  if (parts[0] !== "scrypt") return null;
  if (parts.length === 3 && parts[1] && parts[2]) {
    return { n: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, salt: parts[1], hash: parts[2] };
  }
  if (parts.length === 6 && parts[1] && parts[2] && parts[3] && parts[4] && parts[5]) {
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
    return { n, r, p, salt: parts[4], hash: parts[5] };
  }
  return null;
}
