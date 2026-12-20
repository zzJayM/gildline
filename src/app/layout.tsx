import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Instrument_Sans } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { loadActorFromRequest } from "@/lib/session";
import { billingStatus, workshopMeta } from "@/lib/store";
import { runWithActor } from "@/lib/actor";
import { requiresSession } from "@/lib/public-paths";
import "./globals.css";

const sans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gildline",
  description: "Plan software work and watch the health of that work and its services in one workshop.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const actor = await loadActorFromRequest();
  const headerList = await headers();
  const publicStatus = headerList.get("x-gildline-public-status") === "1";
  const pathname = headerList.get("x-gildline-path") ?? "";
  if (!actor && pathname && requiresSession(pathname)) {
    redirect(`/sign-in?next=${encodeURIComponent(pathname)}`);
  }
  return (
    <html lang="en" className={sans.variable}>
      <body>
        {actor && !publicStatus ? (
          await runWithActor(actor, async () => {
            const [meta, billing] = await Promise.all([workshopMeta(), billingStatus()]);
            return (
              <AppShell
                workshopName={meta.name}
                billingLabel={billing.label}
                userName={actor.name}
              >
                {children}
              </AppShell>
            );
          })
        ) : (
          children
        )}
      </body>
    </html>
  );
}
