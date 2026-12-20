import Link from "next/link";
import { notFound } from "next/navigation";
import { formatWhen } from "@/lib/format";
import { routeId } from "@/lib/route-id";
import { buildTimeline } from "@/lib/timeline";

const LABELS = {
  commit: "Commit",
  review: "Review",
  build: "Build",
  deployment: "Deployment",
  alert: "Alert",
} as const;

export default async function TimelineDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const timeline = await buildTimeline(routeId(id));
  if (!timeline) notFound();
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/timeline">Timeline</Link>
            {timeline.projectKey ? ` / ${timeline.projectKey}` : ""}
          </p>
          <h1>{timeline.commit}</h1>
          <p>Each step comes from a stored record. A missing step is named instead of filled in.</p>
        </div>
      </header>
      <ol className="timeline">
        {timeline.entries.map((entry, index) => (
          <li key={`${entry.kind}-${index}`} className={entry.missing ? "timeline-item missing" : "timeline-item"}>
            <p className="timeline-kind">{LABELS[entry.kind]}</p>
            {entry.href ? <Link href={entry.href}>{entry.title}</Link> : <strong>{entry.title}</strong>}
            <p className="muted">{entry.detail}</p>
            {entry.at ? <p className="muted">{formatWhen(entry.at)}</p> : null}
          </li>
        ))}
      </ol>
    </>
  );
}
