import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { InputError } from "./validate";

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
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        response.on("end", () => {
          const headers = new Headers();
          for (const [key, value] of Object.entries(response.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }
          const status = response.statusCode ?? 502;
          const empty = status === 204 || status === 205 || status === 304;
          resolve(new Response(empty ? null : Buffer.concat(chunks), { status, headers }));
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("The outbound request timed out")));
    request.on("error", reject);
    if (init.body) request.write(init.body);
    request.end();
  });
}

function blockedAddress(address: string): boolean {
  const value = address.toLowerCase();
  if (value === "::" || value === "::1" || value.startsWith("fe80:") || value.startsWith("ff")) return true;
  if (value.startsWith("fc") || value.startsWith("fd")) return published();
  const mapped = value.startsWith("::ffff:") ? value.slice(7) : value;
  const parts = mapped.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts;
  if (a === 169 && b === 254) return true;
  if (a === 0 || a >= 224) return true;
  if (!published()) return false;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function published(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim());
}
