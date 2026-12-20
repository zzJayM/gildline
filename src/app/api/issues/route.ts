import { handleRouteError, readJsonBody } from "@/lib/http";
import { createIssue, getProjectByKey, listPeople } from "@/lib/store";
import { InputError, issuePriority, issueStatus, optionalText, requireText } from "@/lib/validate";
import { splitLabels } from "@/lib/format";

export async function POST(request: Request) {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const project = await getProjectByKey(requireText(body.projectKey, "Project", 12));
    if (!project) throw new InputError("Project not found");
    const assigneeId = optionalText(body.assigneeId, "Assignee", 80) || null;
    if (assigneeId) {
      const people = await listPeople();
      if (!people.some((person) => person.id === assigneeId)) throw new InputError("Assignee not found");
    }
    const issue = await createIssue({
      projectId: project.id,
      title: requireText(body.title, "Title", 160),
      body: optionalText(body.body, "Details", 4000),
      status: body.status ? issueStatus(body.status) : "backlog",
      priority: body.priority ? issuePriority(body.priority) : "medium",
      assigneeId,
      labels: splitLabels(optionalText(body.labels, "Labels", 200)),
    });
    return Response.json(issue, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
