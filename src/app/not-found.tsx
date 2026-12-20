import Link from "next/link";
import { PublicFrame } from "@/components/PublicFrame";
import { loadActorFromRequest } from "@/lib/session";

export default async function NotFound() {
  const actor = await loadActorFromRequest();
  const body = (
    <article className="card stack">
      <h1>That page is not here</h1>
      <p className="muted">The address may have been mistyped, or the page may have moved.</p>
      <Link className="btn" href="/">
        {actor ? "Back to the bench" : "Back to the home page"}
      </Link>
    </article>
  );
  if (actor) return body;
  return (
    <PublicFrame>
      <div className="public-section">{body}</div>
    </PublicFrame>
  );
}
