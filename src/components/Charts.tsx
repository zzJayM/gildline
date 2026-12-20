import type { SeriesPoint } from "@/lib/types";

function maxValue(points: SeriesPoint[]): number {
  return Math.max(1, ...points.map((point) => point.value));
}

function formatTick(value: number, unit: string): string {
  if (unit.includes("ms") && value >= 1000) return `${Math.round(value / 60000) || 1}m`;
  if (unit.includes("%")) return `${Math.round(value)}%`;
  return `${Math.round(value)}${unit}`;
}

function showLabel(index: number, total: number): boolean {
  if (total <= 8) return true;
  if (index === 0 || index === total - 1) return true;
  return index % 2 === 0;
}

export function LineChart({ points, unit = "" }: { points: SeriesPoint[]; unit?: string }) {
  const width = 560;
  const height = 190;
  const pad = { top: 18, right: 28, bottom: 32, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = maxValue(points);
  const coords = points.map((point, index) => {
    const x = pad.left + (points.length <= 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
    const y = pad.top + innerH - (point.value / max) * innerH;
    return { ...point, x, y };
  });
  const line = coords.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${pad.left},${pad.top + innerH} ${line} ${pad.left + innerW},${pad.top + innerH}`;

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Line chart">
      <line className="axis" x1={pad.left} y1={pad.top + innerH} x2={pad.left + innerW} y2={pad.top + innerH} />
      <polygon className="area" points={area} />
      <polyline className="line" points={line} />
      {coords.map((point, index) => (
        <g key={`${point.label}-${index}`}>
          <circle cx={point.x} cy={point.y} r="2.6" fill="#8d6a32" />
          {showLabel(index, coords.length) ? (
            <text x={point.x} y={height - 8} textAnchor={index === coords.length - 1 ? "end" : "middle"}>
              {point.label}
            </text>
          ) : null}
        </g>
      ))}
      <text x="4" y={pad.top + 4}>
        {formatTick(max, unit)}
      </text>
      <text x="4" y={pad.top + innerH}>
        0
      </text>
    </svg>
  );
}

export function BarChart({ points }: { points: SeriesPoint[] }) {
  const width = 560;
  const height = 190;
  const pad = { top: 18, right: 36, bottom: 32, left: 32 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = maxValue(points);
  const gap = 8;
  const barW = Math.max(8, innerW / Math.max(points.length, 1) - gap);

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Bar chart">
      <line className="axis" x1={pad.left} y1={pad.top + innerH} x2={pad.left + innerW} y2={pad.top + innerH} />
      {points.map((point, index) => {
        const h = (point.value / max) * innerH;
        const x = pad.left + index * (barW + gap);
        const y = pad.top + innerH - h;
        return (
          <g key={`${point.label}-${index}`}>
            <rect className="bar" x={x} y={y} width={barW} height={h} rx="3" />
            {showLabel(index, points.length) ? (
              <text x={x + barW / 2} y={height - 8} textAnchor="middle">
                {point.label}
              </text>
            ) : null}
          </g>
        );
      })}
      <text x="4" y={pad.top + 4}>
        {Math.round(max)}
      </text>
    </svg>
  );
}
