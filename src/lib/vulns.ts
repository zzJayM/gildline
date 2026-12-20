export type DependencyQuery = {
  name: string;
  version: string;
};

export type VulnerabilityHit = {
  name: string;
  version: string;
  id: string;
  summary: string;
};

export function vulnerabilityDatabaseEnabled(): boolean {
  return process.env.GILDLINE_VULN_DB !== "off";
}

function databaseUrl(): string {
  return process.env.GILDLINE_OSV_URL?.trim() || "https://api.osv.dev/v1/querybatch";
}

export async function queryVulnerabilities(packages: DependencyQuery[]): Promise<VulnerabilityHit[]> {
  if (packages.length === 0) return [];
  const response = await fetch(databaseUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      queries: packages.map((item) => ({
        package: { name: item.name, ecosystem: "npm" },
        version: item.version,
      })),
    }),
  });
  if (!response.ok) throw new Error("The vulnerability database could not be reached.");
  const body = (await response.json()) as { results?: Array<{ vulns?: Array<{ id?: string; summary?: string }> }> };
  const hits: VulnerabilityHit[] = [];
  packages.forEach((item, index) => {
    for (const vuln of body.results?.[index]?.vulns ?? []) {
      hits.push({
        name: item.name,
        version: item.version,
        id: String(vuln.id ?? "unknown"),
        summary: String(vuln.summary ?? "The vulnerability database reported this version."),
      });
    }
  });
  return hits;
}
