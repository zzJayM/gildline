import { notFound } from "next/navigation";
import { Mark } from "@/components/Mark";
import { formatWhen, serviceStatusLabel } from "@/lib/format";
import { readPublicStatusPage } from "@/lib/status-pages";
import type { ServiceStatus } from "@/lib/types";

export default async function PublicStatusPage({
  params,
}: {
  params: Promise<{ workspace: string; slug: string }>;
}) {
  const { workspace, slug } = await params;
  const page = await readPublicStatusPage(workspace, slug);
  if (!page) notFound();
  const healthy = page.services.every((service) => service.status === "healthy");
  return (
    <main className="public-page">
      <header className="public-header">
        <div className="brand">
          <Mark />
          <div>
            <strong>Gildline</strong>
            <span>Service status</span>
          </div>
        </div>
      </header>
      <section className="hero">
        <p className="public-lead">{page.projectName}</p>
        <h1>{page.title}</h1>
        <p>{healthy ? "Every listed service is working." : "One or more listed services need attention."}</p>
      </section>
      <section className="public-section">
        <div className="stack">
          {page.services.map((service) => (
            <article key={service.name} className="card spread">
              <div>
                <h2>{service.name}</h2>
                <p className="muted">Checked {formatWhen(service.checkedAt)}</p>
              </div>
              <strong>{serviceStatusLabel(service.status as ServiceStatus)}</strong>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
