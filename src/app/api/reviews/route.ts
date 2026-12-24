import { handleRouteError, readJsonBody } from "@/lib/http";
import { createReview, getIssueById, listPeople, listProjects } from "@/lib/store";
import { assertGitRef } from "@/lib/git-ref";
import { InputError, optionalText, requireText } from "@/lib/validate";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const projectId = requireText(body.projectId, "Project", 80);
    const projects = await listProjects();
    if (!projects.some((project) => project.id === projectId)) throw new InputError("Project not found");
    const people = await listPeople();
    const authorId = optionalText(body.authorId, "Author", 80) || null;
    const reviewerId = optionalText(body.reviewerId, "Reviewer", 80) || null;
    if (authorId && !people.some((person) => person.id === authorId)) throw new InputError("Author not found");
    if (reviewerId && !people.some((person) => person.id === reviewerId)) throw new InputError("Reviewer not found");
    const issueId = optionalText(body.issueId, "Issue", 80) || null;
    if (issueId) {
      const issue = await getIssueById(issueId);
      if (!issue || issue.projectId !== projectId) throw new InputError("Linked issue not found");
    }
    const review = await createReview({
      projectId,
      title: requireText(body.title, "Title", 160),
      summary: optionalText(body.summary, "Summary", 2000),
      authorId,
      reviewerId,
      sourceRef: assertGitRef(requireText(body.sourceRef, "Source", 80), "Source"),
      targetRef: assertGitRef(optionalText(body.targetRef, "Target", 80) || "main", "Target"),
      issueId,
    });
    return Response.json(review, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
