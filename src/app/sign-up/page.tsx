import { Suspense } from "react";
import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { Mark } from "@/components/Mark";

export default function SignUpPage() {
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
            <Link href="/pricing">See pricing</Link>
            <Link href="/sign-in">Sign in</Link>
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
