import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueEditor } from "@/components/IssueEditor";
import { StatusPill } from "@/components/StatusPill";
import { formatWhen, reviewStatusLabel } from "@/lib/format";
import { getIssue, listIssueNotes, listPeople, listReviews } from "@/lib/store";

export default async function IssuePage({
  params,
}: {
  params: Promise<{ key: string; number: string }>;
}) {
  const { key, number } = await params;
  const issue = await getIssue(key, Number(number));
  if (!issue) notFound();
  const [notes, people, reviews] = await Promise.all([
    listIssueNotes(issue.id),
    listPeople(),
    listReviews({ projectId: issue.projectId }),
  ]);
  const linked = reviews.filter((review) => review.issueId === issue.id);
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href={`/projects/${issue.projectKey}`}>
              {issue.projectName}
            </Link>{" "}
            / {issue.projectKey}-{issue.number}
          </p>
          <h1>{issue.title}</h1>
          <p>Updated {formatWhen(issue.updatedAt)}</p>
        </div>
      </header>
      <IssueEditor key={issue.id} issue={issue} notes={notes} people={people} />
      <article className="card" style={{ marginTop: 16 }}>
        <h2>Linked reviews</h2>
        {linked.length === 0 ? <p className="muted">No reviews point at this issue yet.</p> : null}
        <div className="stack">
          {linked.map((review) => (
            <Link key={review.id} href={`/reviews/${review.id}`} className="spread">
              <span>
                {review.projectKey}-{review.number} · {review.title}
              </span>
              <StatusPill value={review.status} label={reviewStatusLabel(review.status)} />
            </Link>
          ))}
        </div>
      </article>
    </>
  );
}
