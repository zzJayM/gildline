import type { Project, TimeRange } from "@/lib/types";

export function RangeFilters({
  range,
  projectKey,
  projects,
  action,
  allowMonth = true,
}: {
  range: TimeRange;
  projectKey?: string;
  projects: Project[];
  action: string;
  allowMonth?: boolean;
}) {
  return (
    <form className="filters" action={action}>
      <select name="range" defaultValue={range}>
        <option value="1d">Last day</option>
        <option value="7d">Last week</option>
        {allowMonth ? <option value="30d">Last month</option> : null}
      </select>
      <select name="project" defaultValue={projectKey ?? ""}>
        <option value="">Every project</option>
        {projects.map((project) => (
          <option key={project.id} value={project.key}>
            {project.name}
          </option>
        ))}
      </select>
      <button className="btn secondary" type="submit">
        Apply
      </button>
    </form>
  );
}
