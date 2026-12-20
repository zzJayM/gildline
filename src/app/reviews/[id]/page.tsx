import Link from "next/link";
import { notFound } from "next/navigation";
import { LineCommentForm } from "@/components/CapabilityForms";
import { ReviewActions } from "@/components/ReviewActions";
import { StatusPill } from "@/components/StatusPill";
import { listApprovals, listReviewComments, reviewDiff } from "@/lib/diffs";
import { formatWhen, reviewStatusLabel } from "@/lib/format";
import { getBranchRule } from "@/lib/protect";
import { getRepositoryById } from "@/lib/repos";
import { routeId } from "@/lib/route-id";
import { getReview } from "@/lib/store";

export default async function ReviewDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const review = await getReview(routeId(id));
  if (!review) notFound();
  const repository = review.repositoryId ? await getRepositoryById(review.repositoryId) : null;
  const [diff, comments, approvals, rule] = await Promise.all([
    reviewDiff(review.id),
    listReviewComments(review.id),
    listApprovals(review.id),
    review.repositoryId ? getBranchRule(review.repositoryId, review.targetRef) : Promise.resolve(null),
  ]);
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/reviews">Reviews</Link> / {review.projectKey}-{review.number}
          </p>
          <h1>{review.title}</h1>
          <p>
            {review.sourceRef} into {review.targetRef} · updated {formatWhen(review.updatedAt)}
          </p>
        </div>
        <StatusPill value={review.status} label={reviewStatusLabel(review.status)} />
      </header>
      <div className="grid grid-2">
        <article className="card stack">
          <h2>Summary</h2>
          <p>{review.summary || "No summary yet."}</p>
          <p className="muted">
            Author {review.authorName ?? "Unknown"} · Reviewer {review.reviewerName ?? "Unassigned"}
          </p>
          {repository ? (
            <p>
              Repository <Link href={`/repos/${repository.name}?ref=${encodeURIComponent(review.sourceRef)}`}>{repository.name}</Link>
              {" · "}
              {review.sourceRef}
            </p>
          ) : (
            <p className="muted">No repository is connected to this project yet.</p>
          )}
          {review.issueId && review.issueNumber ? (
            <Link href={`/projects/${review.projectKey}/issues/${review.issueNumber}`}>
              Linked issue {review.projectKey}-{review.issueNumber}: {review.issueTitle}
            </Link>
          ) : (
            <p className="muted">No linked issue.</p>
          )}
        </article>
        <article className="card stack">
          <h2>Decision</h2>
          <p className="muted">
            {approvals.length} approval{approvals.length === 1 ? "" : "s"}
            {rule ? ` · ${rule.requiredApprovals} required to merge into ${rule.branch}` : ""}
          </p>
          <ReviewActions id={review.id} status={review.status} />
        </article>
      </div>
      <article className="card stack" style={{ marginTop: 16 }}>
        <h2>Code change</h2>
        {diff.note ? <p className="muted">{diff.note}</p> : null}
        {diff.files.map((file) => (
          <section key={file.path}>
            <h3>{file.path}</h3>
            <div className="diff">
              {file.lines.map((line, index) => (
                <div key={index} className={`diff-line ${line.kind}`}>
                  <span className="diff-no">{line.newLine ?? line.oldLine ?? ""}</span>
                  <code>{line.text}</code>
                  {line.newLine ? <LineCommentForm reviewId={review.id} path={file.path} line={line.newLine} /> : null}
                </div>
              ))}
            </div>
          </section>
        ))}
        <h3>Line comments</h3>
        {comments.length === 0 ? <p className="muted">No line comments yet.</p> : null}
        {comments.map((comment) => (
          <p key={comment.id}>
            <strong>
              {comment.path}:{comment.line}
            </strong>{" "}
            {comment.authorName}: {comment.body}
          </p>
        ))}
      </article>
    </>
  );
}
