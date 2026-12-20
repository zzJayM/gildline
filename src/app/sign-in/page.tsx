import { Suspense } from "react";
import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { Mark } from "@/components/Mark";
import { safeNextPath } from "@/lib/redirect";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const rawNext = (await searchParams).next;
  const next = rawNext ? safeNextPath(rawNext) : "";
  const kept = next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "";
  const pricingHref = next.startsWith("/pricing") ? next : "/pricing";

  return (
    <main className="auth-page">
      <section className="auth-aside">
        <Link href="/" className="brand">
          <Mark />
          <div>
            <strong>Gildline</strong>
            <span>Private workshop</span>
          </div>
        </Link>
        <div>
          <h1>Open the workshop you belong to.</h1>
          <p className="public-lead">Sign in to reach the plan, the repository, and the live signals for that workshop.</p>
          <ul className="auth-points">
            <li>The board, reviews, and builds stay with the project.</li>
            <li>Each account sees only the workshops it belongs to.</li>
          </ul>
          <p className="auth-links">
            <Link href={pricingHref}>See pricing</Link>
            <Link href={`/sign-up${kept}`}>Create account</Link>
          </p>
        </div>
      </section>
      <section className="auth-panel">
        <Suspense>
          <AuthForm mode="sign-in" />
        </Suspense>
      </section>
    </main>
  );
}
