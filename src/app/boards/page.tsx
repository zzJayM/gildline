import Link from "next/link";
import { BoardForm, ImportExampleForm } from "@/components/CapabilityForms";
import { listBoards, listFolders, listPlugins } from "@/lib/boards";

export default async function BoardsPage() {
  const [boards, folders, plugins] = await Promise.all([listBoards(), listFolders(), listPlugins()]);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Boards</h1>
          <p>Keep dashboards in folders and choose who can open or change them.</p>
        </div>
      </header>
      <div className="grid grid-2">
        <article className="card">
          <h2>New dashboard</h2>
          <BoardForm />
        </article>
        <article className="card stack">
          <h2>Import</h2>
          <ImportExampleForm />
          <h2>Plugins</h2>
          {plugins.length === 0 ? <p className="muted">No plugins installed.</p> : null}
          {plugins.map((plugin) => (
            <p key={plugin.pluginId}>
              {plugin.name} {plugin.version}
            </p>
          ))}
        </article>
      </div>
      <article className="card" style={{ marginTop: 16 }}>
        <h2>Dashboards</h2>
        {boards.length === 0 ? <p className="muted">No dashboards you can open yet.</p> : null}
        {[...folders, { id: "", name: "No folder" }].map((folder) => {
          const grouped = boards.filter((board) => (board.folderId ?? "") === folder.id);
          if (grouped.length === 0) return null;
          return (
            <section key={folder.id || "none"}>
              <h3>{folder.name}</h3>
              {grouped.map((board) => (
                <div key={board.id} className="commit-row">
                  <Link href={`/boards/${board.id}`}>
                    <strong>{board.name}</strong>
                  </Link>
                  <div className="muted">
                    {board.visibility === "restricted" ? "Restricted" : "Workshop"} · {board.canEdit ? "Can edit" : "View only"}
                  </div>
                </div>
              ))}
            </section>
          );
        })}
      </article>
    </>
  );
}
