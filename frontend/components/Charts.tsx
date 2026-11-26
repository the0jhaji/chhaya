"use client";

type Point = { x: number; y: number };

type LineSeries = {
  id: string;
  label: string;
  color: string;
  points: Point[];
  emphasized?: boolean;
};

export function LineChart({
  series,
  cursorX,
  yLabel,
}: {
  series: LineSeries[];
  cursorX?: number;
  yLabel: string;
}) {
  const width = 360;
  const height = 140;
  const pad = { left: 36, right: 8, top: 10, bottom: 22 };
  const xs = series.flatMap((item) => item.points.map((point) => point.x));
  const ys = series.flatMap((item) => item.points.map((point) => point.y));
  const minX = Math.min(0, ...xs);
  const maxX = Math.max(1, ...xs);
  const maxY = Math.max(1, ...ys);
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const sx = (value: number) => pad.left + ((value - minX) / (maxX - minX)) * plotW;
  const sy = (value: number) => pad.top + (1 - value / maxY) * plotH;

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={yLabel}>
      <line x1={pad.left} y1={pad.top} x2={pad.left} y2={height - pad.bottom} className="chart-axis" />
      <line x1={pad.left} y1={height - pad.bottom} x2={width - pad.right} y2={height - pad.bottom} className="chart-axis" />
      <text x={4} y={14} className="chart-label">
        {yLabel}
      </text>
      <text x={width - pad.right} y={height - 4} textAnchor="end" className="chart-label">
        {Math.round(maxX)}s
      </text>
      {cursorX !== undefined ? (
        <line x1={sx(cursorX)} y1={pad.top} x2={sx(cursorX)} y2={height - pad.bottom} className="chart-cursor" />
      ) : null}
      {series.map((item) => {
        if (item.points.length === 0) return null;
        const path = item.points
          .map((point, index) => `${index === 0 ? "M" : "L"}${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`)
          .join(" ");
        return (
          <path
            key={item.id}
            d={path}
            fill="none"
            stroke={item.color}
            strokeWidth={item.emphasized ? 2.4 : 1.3}
            opacity={item.emphasized ? 1 : 0.75}
          />
        );
      })}
    </svg>
  );
}

export function BarChart({
  bars,
  ariaLabel,
}: {
  bars: { id: string; label: string; value: number; color: string }[];
  ariaLabel: string;
}) {
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <div className="bar-chart" role="img" aria-label={ariaLabel}>
      {bars.length === 0 ? <p className="muted">No values.</p> : null}
      {bars.map((bar) => (
        <div key={bar.id} className="bar-row">
          <span>{bar.label}</span>
          <div className="bar-track">
            <div style={{ width: `${(bar.value / max) * 100}%`, background: bar.color }} />
          </div>
          <strong>{Number.isInteger(bar.value) ? bar.value : bar.value.toFixed(1)}</strong>
        </div>
      ))}
    </div>
  );
}
