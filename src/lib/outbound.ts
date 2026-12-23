import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { InputError } from "./validate";

export const MAX_OUTBOUND_BODY_BYTES = 2 * 1024 * 1024;

export type SafeFetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};

export async function assertSafeHttpUrl(raw: string, purpose: string): Promise<URL> {
  const url = parseHttpUrl(raw, purpose);
  await pinnedAddress(url.hostname, purpose);
  return url;
}

export async function assertSafeHost(hostname: string, purpose: string): Promise<void> {
  await pinnedAddress(hostname, purpose);
}

export async function safeHttpFetch(raw: string, purpose: string, init: SafeFetchInit = {}): Promise<Response> {
  const url = parseHttpUrl(raw, purpose);
  const address = await pinnedAddress(url.hostname, purpose);
  return requestPinned(url, address, init);
}

export async function pinnedAddress(hostname: string, purpose: string): Promise<string> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "metadata" || host === "metadata.google.internal") {
    throw new InputError(`${purpose} cannot use an internal address`);
  }
  const addresses = isIP(host) ? [host] : await resolveHost(host, purpose);
  for (const address of addresses) {
    if (blockedAddress(address)) throw new InputError(`${purpose} cannot use a private or local address`);
  }
  const address = addresses[0];
  if (!address) throw new InputError(`${purpose} could not be resolved`);
  return address;
}

export function assertSlackWebhook(destination: string): void {
  let url: URL;
  try {
    url = new URL(destination);
  } catch {
    throw new InputError("Enter an https Slack webhook address");
  }
  const allowed = url.hostname === "hooks.slack.com" || url.hostname === "hooks.slack-gov.com";
  if (url.protocol !== "https:" || !allowed || url.username || url.password) {
    throw new InputError("Enter an https Slack webhook address");
  }
}

function parseHttpUrl(raw: string, purpose: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InputError(`${purpose} is not a valid address`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new InputError(`${purpose} must use http or https`);
  }
  if (url.username || url.password) throw new InputError(`${purpose} must not include a username or password`);
  return url;
}

async function resolveHost(host: string, purpose: string): Promise<string[]> {
  try {
    const records = await lookup(host, { all: true });
    if (records.length === 0) throw new Error("empty");
    return records.map((record) => record.address);
  } catch {
    throw new InputError(`${purpose} could not be resolved`);
  }
}

function requestPinned(url: URL, address: string, init: SafeFetchInit): Promise<Response> {
  const transport = url.protocol === "https:" ? https : http;
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  const timeoutMs = init.timeoutMs ?? 5000;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const request = transport.request(
      {
        host: address,
        port,
        method: init.method ?? "GET",
        path: `${url.pathname}${url.search}`,
        headers: { ...init.headers, host: url.host },
        servername: url.hostname,
        timeout: timeoutMs,
      },
      (response) => {
        const declared = Number(response.headers["content-length"]);
        if (Number.isFinite(declared) && declared > MAX_OUTBOUND_BODY_BYTES) {
          fail(new Error("The outbound response was too large"));
          response.destroy();
          request.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let received = 0;
        response.on("data", (chunk) => {
          if (settled) return;
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          received += buffer.length;
          if (received > MAX_OUTBOUND_BODY_BYTES) {
            fail(new Error("The outbound response was too large"));
            response.destroy();
            request.destroy();
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => {
          if (settled) return;
          settled = true;
          const headers = new Headers();
          for (const [key, value] of Object.entries(response.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }
          const status = response.statusCode ?? 502;
          const empty = status === 204 || status === 205 || status === 304;
          resolve(new Response(empty ? null : Buffer.concat(chunks), { status, headers }));
        });
        response.on("error", (error) => fail(error instanceof Error ? error : new Error("The outbound response failed")));
      },
    );
    request.on("timeout", () => request.destroy(new Error("The outbound request timed out")));
    request.on("error", (error) => fail(error instanceof Error ? error : new Error("The outbound request failed")));
    if (init.body) request.write(init.body);
    request.end();
  });
}

export function blockedAddress(address: string): boolean {
  const value = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!value) return true;
  const version = isIP(value);
  if (version === 4) return blockedIpv4(value);
  if (version === 6) return blockedIpv6(value);
  return value.includes(":") || value.includes(".");
}

function blockedIpv4(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 169 && b === 254) return true;
  if (a === 0 || a >= 224) return true;
  if (!published()) return false;
  if (a === 127 || a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function blockedIpv6(address: string): boolean {
  const hextets = parseIpv6(address);
  if (!hextets) return true;
  if (hextets.every((part) => part === 0)) return true;
  if (hextets.slice(0, 7).every((part) => part === 0) && hextets[7] === 1) return true;
  if ((hextets[0] & 0xffc0) === 0xfe80) return true;
  if ((hextets[0] & 0xff00) === 0xff00) return true;
  if ((hextets[0] & 0xfe00) === 0xfc00) return published();
  const embedded = embeddedIpv4(hextets);
  return embedded ? blockedIpv4(embedded) : false;
}

function embeddedIpv4(hextets: number[]): string | null {
  const mapped = hextets.slice(0, 5).every((part) => part === 0) && hextets[5] === 0xffff;
  const compatible = hextets.slice(0, 6).every((part) => part === 0);
  if (!mapped && !compatible) return null;
  const high = hextets[6];
  const low = hextets[7];
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function parseIpv6(address: string): number[] | null {
  let value = address;
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  const lastColon = value.lastIndexOf(":");
  const tail = lastColon === -1 ? value : value.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = tail.split(".").map((part) => Number(part));
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = parseHextets(halves[0] ?? "");
  const right = halves.length === 2 ? parseHextets(halves[1] ?? "") : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return null;
  return [...left, ...Array<number>(fill).fill(0), ...right];
}

function parseHextets(side: string): number[] | null {
  if (!side) return [];
  const parts = side.split(":");
  const values: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    values.push(Number.parseInt(part, 16));
  }
  return values;
}

function published(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim());
}
