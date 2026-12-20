import Link from "next/link";
import { ReviewForm } from "@/components/ReviewForm";
import { SampleBanner } from "@/components/SampleBanner";
import { StatusPill } from "@/components/StatusPill";
import { formatWhen, reviewStatusLabel } from "@/lib/format";
import { listIssues, listPeople, listProjects, listReviews, workshopMeta } from "@/lib/store";
import { REVIEW_STATUSES } from "@/lib/types";

export default async function ReviewsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; project?: string }>;
}) {
  const params = await searchParams;
  const [projects, people, issues, meta] = await Promise.all([
    listProjects(),
    listPeople(),
    listIssues(),
    workshopMeta(),
  ]);
  const project = projects.find((item) => item.key === params.project?.toUpperCase());
  const status = REVIEW_STATUSES.includes(params.status as (typeof REVIEW_STATUSES)[number])
    ? params.status
    : undefined;
  const reviews = await listReviews({ status, projectId: project?.id });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Reviews</h1>
          <p>Proposed changes, who is looking at them, and whether they have landed.</p>
        </div>
      </header>
      <SampleBanner sampleData={meta.sampleData} />
      <form className="filters">
        <select name="status" defaultValue={status ?? ""}>
          <option value="">Every status</option>
          {REVIEW_STATUSES.map((value) => (
            <option key={value} value={value}>
              {reviewStatusLabel(value)}
            </option>
          ))}
        </select>
        <select name="project" defaultValue={project?.key ?? ""}>
          <option value="">Every project</option>
          {projects.map((item) => (
            <option key={item.id} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
        <button className="btn secondary" type="submit">
          Filter
        </button>
      </form>
      <div className="grid grid-2">
        <div className="stack">
          {reviews.map((review) => (
            <Link key={review.id} href={`/reviews/${review.id}`} className="card">
              <div className="spread">
                <span className="muted">
                  {review.projectKey}-{review.number}
                </span>
                <StatusPill value={review.status} label={reviewStatusLabel(review.status)} />
              </div>
              <h2>{review.title}</h2>
              <p className="muted">
                {review.authorName ?? "Unknown"} · {review.sourceRef} → {review.targetRef} · {formatWhen(review.updatedAt)}
              </p>
            </Link>
          ))}
        </div>
        <ReviewForm projects={projects} people={people} issues={issues} />
      </div>
    </>
  );
}
