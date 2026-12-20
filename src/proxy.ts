import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isPublicPath, requiresSession } from "./lib/public-paths";

const SERVER_CALLERS = ["/api/agent", "/api/billing/paypal/webhook", "/git", "/npm"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (crossSiteWrite(request, pathname)) {
    return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-gildline-path", pathname);
  if (pathname.startsWith("/status/")) requestHeaders.set("x-gildline-public-status", "1");
  if (isPublicPath(pathname) || !requiresSession(pathname)) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  const session = request.cookies.get("gildline_session")?.value;
  if (session && (await sessionIsValid(session))) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  if (await hostedPerson(request)) return NextResponse.next({ request: { headers: requestHeaders } });
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

async function sessionIsValid(token: string): Promise<boolean> {
  try {
    const { actorFromSessionToken } = await import("./lib/session");
    return Boolean(await actorFromSessionToken(token));
  } catch {
    return false;
  }
}

function crossSiteWrite(request: NextRequest, pathname: string): boolean {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return false;
  if (SERVER_CALLERS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return false;
  const site = request.headers.get("sec-fetch-site");
  return Boolean(site && site !== "same-origin" && site !== "none");
}

async function hostedPerson(request: NextRequest): Promise<boolean> {
  if (!process.env.CURSOR_APP_ID?.trim()) return false;
  try {
    const { getIdentity } = await import("../cursor/identity");
    const identity = await getIdentity(request.headers);
    return identity.verified && identity.kind === "person" && (!identity.email || identity.emailVerified);
  } catch {
    return false;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
