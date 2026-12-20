import { ExploreForm } from "@/components/CapabilityForms";

export default function ExplorePage() {
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Explore</h1>
          <p>Query workshop metrics and logs, compare two time windows, or ask a connected source.</p>
        </div>
      </header>
      <article className="card">
        <p className="muted">Examples: metrics latency_ms last 7d · logs level=error last 1d · compare metrics latency_ms 1d vs 7d · source shop-prom up</p>
        <ExploreForm />
      </article>
    </>
  );
}
