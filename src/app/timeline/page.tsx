import Link from "next/link";
import { formatWhen } from "@/lib/format";
import { listTimelineStarts } from "@/lib/timeline";

export default async function TimelineIndexPage() {
  const starts = await listTimelineStarts();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Timeline</h1>
          <p>Open a stored commit to see the review, build, deployment, and any alert that followed it.</p>
        </div>
      </header>
      <article className="card">
        {starts.length === 0 ? <p className="muted">No builds with a commit are stored yet.</p> : null}
        <div className="stack">
          {starts.map((item) => (
            <Link key={item.id} href={`/timeline/${item.id}`} className="commit-row">
              <strong>{item.label}</strong>
              <div className="muted">{formatWhen(item.at)}</div>
            </Link>
          ))}
        </div>
      </article>
    </>
  );
}
