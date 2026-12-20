import Link from "next/link";
import { notFound } from "next/navigation";
import { BoardGrantForm } from "@/components/CapabilityForms";
import { listMembers } from "@/lib/accounts";
import { currentActor } from "@/lib/actor";
import { getBoard, listBoardGrants } from "@/lib/boards";
import { runExplore } from "@/lib/explore";
import { routeId } from "@/lib/route-id";

export default async function BoardDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(routeId(id));
  if (!board) notFound();
  const actor = await currentActor();
  const [members, grants] = await Promise.all([listMembers(actor.workspaceId), listBoardGrants(board.id)]);
  const panels = [];
  for (const panel of board.definition.panels) {
    panels.push({ title: panel.title, result: await runExplore(panel.query) });
  }
  return (
    <>
      <header className="page-head">
        <div>
          <p className="muted">
            <Link href="/boards">Boards</Link>
          </p>
          <h1>{board.name}</h1>
          <p>{board.canEdit ? "You can change this dashboard." : "You can view this dashboard."}</p>
        </div>
      </header>
      <div className="stack">
        {panels.map((panel) => (
          <article key={panel.title} className="card">
            <h2>{panel.title}</h2>
            {panel.result.note ? <p className="muted">{panel.result.note}</p> : null}
            <table className="table">
              <thead>
                <tr>
                  {panel.result.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {panel.result.rows.slice(0, 8).map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
        {actor.role === "owner" ? (
          <article className="card stack">
            <h2>Access</h2>
            <p className="muted">
              {board.visibility === "restricted"
                ? "Only the owner, the person who saved it, and people given access can open this dashboard."
                : "Everyone in the workshop can open this dashboard. A grant can still allow editing."}
            </p>
            {grants.length === 0 ? <p className="muted">No extra access has been given yet.</p> : null}
            {grants.map((grant) => (
              <p key={grant.userId}>
                {members.find((member) => member.userId === grant.userId)?.name ?? grant.userId}: {grant.access}
              </p>
            ))}
            {members.some((member) => member.userId !== actor.userId) ? (
              <BoardGrantForm
                dashboardId={board.id}
                members={members.filter((member) => member.userId !== actor.userId).map((member) => ({ userId: member.userId, name: member.name }))}
              />
            ) : (
              <p className="muted">Add another workshop member before granting access.</p>
            )}
          </article>
        ) : null}
      </div>
    </>
  );
}
