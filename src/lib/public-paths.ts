const PUBLIC = [
  "/sign-in",
  "/sign-up",
  "/api/auth",
  "/api/health",
  "/api/agent",
  "/api/billing/paypal/webhook",
  "/git",
  "/npm",
  "/pages",
  "/icon.svg",
];

const WORKSHOP = [
  "/agents",
  "/alerts",
  "/boards",
  "/explore",
  "/intake",
  "/logs",
  "/members",
  "/monitors",
  "/packages",
  "/projects",
  "/releases",
  "/repos",
  "/reviews",
  "/runs",
  "/sites",
  "/sources",
  "/status",
  "/timeline",
  "/traces",
  "/watch",
];

export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/pricing" ||
    pathname.startsWith("/status/") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/samples") ||
    pathname.startsWith("/logo/") ||
    PUBLIC.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  );
}

export function requiresSession(pathname: string): boolean {
  if (isPublicPath(pathname)) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return true;
  return WORKSHOP.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}
