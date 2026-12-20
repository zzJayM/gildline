import { Mark } from "@/components/Mark";

export default function StatusNotFound() {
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
        <h1>This status page is not available</h1>
        <p>No public status page is published at this address.</p>
      </section>
    </main>
  );
}
