import { Suspense } from "react";
import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { Mark } from "@/components/Mark";
import { safeNextPath } from "@/lib/redirect";

export default async function SignUpPage({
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
          <h1>Start a private workshop.</h1>
          <p className="public-lead">A new account begins with a 7-day trial and no credit card.</p>
          <ul className="auth-points">
            <li>The trial includes every current feature.</li>
            <li>After the trial, a limited free plan stays available.</li>
          </ul>
          <p className="auth-links">
            <Link href={pricingHref}>See pricing</Link>
            <Link href={`/sign-in${kept}`}>Sign in</Link>
          </p>
        </div>
      </section>
      <section className="auth-panel">
        <Suspense>
          <AuthForm mode="sign-up" />
        </Suspense>
      </section>
    </main>
  );
}
