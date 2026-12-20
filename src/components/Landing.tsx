import Link from "next/link";
import { PublicFrame } from "./PublicFrame";

const CAPABILITIES = [
  {
    title: "Plan the work",
    text: "Create a project, move issues across the board, and leave notes on the work that still needs a decision.",
  },
  {
    title: "Bring a repository in",
    text: "Host Git over HTTP or SSH, or import a public GitHub repository with its issues and pull requests. The import only reads from GitHub.",
  },
  {
    title: "Read the change",
    text: "Open a review to see the line-by-line diff, comment on a line, and protect the branch that receives the merge.",
  },
  {
    title: "Build and release",
    text: "Run a build, keep the output, and deploy a passed build. After the deploy, Gildline compares errors and response times from before and after the release.",
  },
  {
    title: "Follow the change",
    text: "Open a timeline for a stored commit and see its review, build, deployment, and any later alert. A missing step is named instead of filled in.",
  },
  {
    title: "Watch the service",
    text: "Keep monitors, logs, metrics, and traces with the project. Publish a status page from the services you choose, or leave that page private.",
  },
];

const STEPS = [
  {
    title: "Name the work",
    text: "An issue, or a pull request brought in from GitHub, sits on the project that owns it.",
  },
  {
    title: "Hold the code",
    text: "The repository keeps the change. A review records what was read, and a branch rule can refuse a direct push.",
  },
  {
    title: "Check and release",
    text: "A build stores its result. A passed build can be deployed, and the release check says whether the service got worse.",
  },
  {
    title: "See what followed",
    text: "The timeline lines up the stored records. A published status page shows customers whether the chosen services are working.",
  },
];

export function Landing() {
  return (
    <PublicFrame>
      <section className="site-hero">
        <div className="site-hero-copy">
          <p className="site-kicker">Private workshop</p>
          <h1>The plan, the code, and the live service stay together.</h1>
          <p>
            Gildline is a workshop for a small team. Open an account, keep the repository beside the work, and follow a
            change through review, build, release, and the health of the service that runs it. A new workshop starts with
            a <span className="nowrap">7-day</span> trial and no credit card.
          </p>
          <div className="hero-actions">
            <Link className="btn" href="/sign-up">
              Start the trial
            </Link>
            <Link className="btn secondary" href="/pricing">
              See pricing
            </Link>
          </div>
        </div>
        <ol className="site-path" aria-label="A change moving through Gildline">
          <li>
            <span>Plan</span>
            <strong>Issue on the board</strong>
          </li>
          <li>
            <span>Review</span>
            <strong>Diff and approval</strong>
          </li>
          <li>
            <span>Build</span>
            <strong>Stored run output</strong>
          </li>
          <li>
            <span>Release</span>
            <strong>Health check after deploy</strong>
          </li>
          <li>
            <span>Watch</span>
            <strong>Timeline and status</strong>
          </li>
        </ol>
      </section>

      <section className="site-section" id="capabilities">
        <div className="site-section-head">
          <p className="site-kicker">Capabilities</p>
          <h2>What the workshop holds</h2>
          <p>Each part below is already in Gildline. A new account can try them during the trial.</p>
        </div>
        <div className="site-capabilities">
          {CAPABILITIES.map((item) => (
            <article key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="site-section site-together" id="together">
        <div className="site-section-head">
          <p className="site-kicker">How it fits</p>
          <h2>One change, kept on the same project</h2>
          <p>
            The pieces are useful on their own. They are easier to trust when the issue, the repository, the build, and
            the later signal still point at the same work.
          </p>
        </div>
        <ol className="site-steps">
          {STEPS.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="site-section site-start">
        <div className="site-section-head">
          <p className="site-kicker">Start</p>
          <h2>Try the workshop, then choose a flat plan</h2>
          <p>The trial includes every current feature. After that, a limited free plan stays available.</p>
        </div>
        <div className="site-prices">
          <article>
            <h3>Free trial</h3>
            <p className="price">7 days</p>
            <p className="muted">of full access</p>
            <p className="muted">No credit card</p>
          </article>
          <article>
            <h3>Monthly</h3>
            <p className="price">$6.99</p>
            <p className="muted">a month</p>
            <p className="muted">Billed monthly</p>
          </article>
          <article>
            <h3>Annual</h3>
            <p className="price">$65.88</p>
            <p className="muted">billed once a year</p>
            <p className="muted">$5.49 a month</p>
          </article>
          <article>
            <h3>2 years</h3>
            <p className="price">$119.76</p>
            <p className="muted">paid all at once</p>
            <p className="muted">$4.99 a month</p>
          </article>
          <article>
            <h3>Enterprise</h3>
            <p className="price">Contact us</p>
            <p className="muted">No price listed</p>
          </article>
        </div>
        <div className="hero-actions">
          <Link className="btn" href="/sign-up">
            Create account
          </Link>
          <Link className="btn secondary" href="/pricing">
            See pricing
          </Link>
        </div>
      </section>
    </PublicFrame>
  );
}
