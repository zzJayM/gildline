import Link from "next/link";
import { PublicNav } from "./PublicNav";

export function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="public-page public-site">
      <PublicNav />
      {children}
      <footer className="site-footer">
        <div>
          <strong>Gildline</strong>
          <p>A private workshop for the plan, the repository, and the service that follows.</p>
        </div>
        <nav>
          <Link href="/#capabilities">Capabilities</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/sign-up">Create account</Link>
          <Link href="/sign-in">Sign in</Link>
        </nav>
        <p className="site-license">Self-hostable.</p>
      </footer>
    </div>
  );
}
