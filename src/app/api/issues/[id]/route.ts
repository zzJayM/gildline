import { splitLabels } from "@/lib/format";
import { handleRouteError, readJsonBody } from "@/lib/http";
import { listPeople, updateIssue } from "@/lib/store";
import { InputError, issuePriority, issueStatus, optionalText, requireText } from "@/lib/validate";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const patch: Parameters<typeof updateIssue>[1] = {};
    if (body.title !== undefined) patch.title = requireText(body.title, "Title", 160);
    if (body.body !== undefined) patch.body = optionalText(body.body, "Details", 4000);
    if (body.status !== undefined) patch.status = issueStatus(body.status);
    if (body.priority !== undefined) patch.priority = issuePriority(body.priority);
    if (body.labels !== undefined) patch.labels = splitLabels(optionalText(body.labels, "Labels", 200));
    if (body.assigneeId !== undefined) {
      const assigneeId = optionalText(body.assigneeId, "Assignee", 80) || null;
      if (assigneeId) {
        const people = await listPeople();
        if (!people.some((person) => person.id === assigneeId)) throw new InputError("Assignee not found");
      }
      patch.assigneeId = assigneeId;
    }
    const issue = await updateIssue(id, patch);
    return Response.json(issue);
  } catch (error) {
    return handleRouteError(error);
  }
}
