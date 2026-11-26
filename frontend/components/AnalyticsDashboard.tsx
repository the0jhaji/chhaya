"use client";

import { useMemo } from "react";
import { BarChart, LineChart } from "@/components/Charts";
import { activitySeries, entityTracks, eventCounts } from "@/lib/analytics";
import { colorForEntity } from "@/lib/entityVisual";
import { formatClock } from "@/lib/playback";
import type { SimulationResult } from "@/lib/types";

type Props = {
  result: SimulationResult | null;
  runs: SimulationResult[];
  compareId: string;
  timeS: number;
  selectedEntityId: string | null;
  selectedEventIndex: number | null;
  onSelectEntity: (entityId: string) => void;
  onSelectEvent: (index: number) => void;
  onSelectRun: (simulationId: string) => void;
  onCompare: (simulationId: string) => void;
};

function metricText(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export default function AnalyticsDashboard({
  result,
  runs,
  compareId,
  timeS,
  selectedEntityId,
  selectedEventIndex,
  onSelectEntity,
  onSelectEvent,
  onSelectRun,
  onCompare,
}: Props) {
  const tracks = useMemo(() => (result ? entityTracks(result.snapshots) : []), [result]);
  const activity = useMemo(() => (result ? activitySeries(result.snapshots) : []), [result]);
  const counts = useMemo(() => (result ? eventCounts(result) : []), [result]);
  const compare = runs.find((run) => run.simulation_id === compareId && run.simulation_id !== result?.simulation_id) ?? null;

  if (!result) {
    return (
      <section className="analytics-dock">
        <header className="panel-heading">
          <h2>Analytics</h2>
          <span>No simulation</span>
        </header>
        <p className="muted">Run a simulation to see metrics, tracks, and events from the backend result.</p>
      </section>
    );
  }

  const metrics = result.metrics;
  const cards = [
    ["Entities", String(metrics.entity_count)],
    ["Steps", String(metrics.step_count)],
    ["Events", String(metrics.event_count)],
    ["Distance", `${metricText(metrics.total_distance_m, 0)} m`],
    ["Avg speed", `${metricText(metrics.mean_speed_mps, 2)} m/s`],
    ["Activity", metricText(metrics.activity_ratio, 2)],
    ["Spread", `${metricText(metrics.spatial_spread_m, 0)} m`],
    ["Coverage", metricText(metrics.coverage_ratio, 2)],
    ["Uncertainty", metricText(metrics.uncertainty_index, 3)],
    ["Confidence", metricText(metrics.confidence, 3)],
  ];

  return (
    <section className="analytics-dock">
      <header className="analytics-head">
        <div>
          <h2>Analytics</h2>
          <p className="muted">
            {result.metadata.scenario_name} · seed {result.configuration.seed} · {result.simulation_id.slice(0, 8)}
          </p>
        </div>
        <label>
          Compare
          <select value={compareId} onChange={(event) => onCompare(event.target.value)}>
            <option value="">None</option>
            {runs
              .filter((run) => run.simulation_id !== result.simulation_id)
              .map((run) => (
                <option key={run.simulation_id} value={run.simulation_id}>
                  {run.metadata.scenario_name} · seed {run.configuration.seed}
                </option>
              ))}
          </select>
        </label>
      </header>

      <div className="metric-grid">
        {cards.map(([label, value]) => (
          <article key={label} className="metric-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>

      <div className="chart-grid">
        <article>
          <h3>Distance over time</h3>
          <LineChart
            yLabel="m"
            cursorX={timeS}
            series={tracks.map((track) => ({
              id: track.id,
              label: track.name,
              color: colorForEntity(track.entityType, "active"),
              emphasized: track.id === selectedEntityId,
              points: track.points.map((point) => ({ x: point.timeS, y: point.distanceM })),
            }))}
          />
        </article>
        <article>
          <h3>Speed over time</h3>
          <LineChart
            yLabel="m/s"
            cursorX={timeS}
            series={tracks.map((track) => ({
              id: track.id,
              label: track.name,
              color: colorForEntity(track.entityType, "active"),
              emphasized: track.id === selectedEntityId,
              points: track.points.map((point) => ({ x: point.timeS, y: point.speedMps })),
            }))}
          />
        </article>
        <article>
          <h3>Activity over time</h3>
          <LineChart
            yLabel="ratio"
            cursorX={timeS}
            series={[
              {
                id: "activity",
                label: "Moving share",
                color: "#d6a34a",
                emphasized: true,
                points: activity.map((point) => ({ x: point.timeS, y: point.ratio })),
              },
            ]}
          />
        </article>
        <article>
          <h3>Event types</h3>
          <BarChart
            ariaLabel="Events by type"
            bars={counts.map((item) => ({
              id: item.type,
              label: item.type.replaceAll("_", " "),
              value: item.count,
              color: item.type === "proximity" ? "#d36b4f" : "#d6a34a",
            }))}
          />
        </article>
        <article>
          <h3>Entity distance</h3>
          <BarChart
            ariaLabel="Distance by entity"
            bars={metrics.entities.map((entity) => {
              const track = tracks.find((item) => item.id === entity.entity_id);
              return {
                id: entity.entity_id,
                label: track?.name ?? entity.entity_id,
                value: entity.distance_m,
                color: colorForEntity(track?.entityType ?? "", "active"),
              };
            })}
          />
        </article>
        <article>
          <h3>Indexes</h3>
          <BarChart
            ariaLabel="Activity, coverage, uncertainty, and confidence"
            bars={[
              { id: "activity", label: "Activity", value: metrics.activity_ratio, color: "#d6a34a" },
              { id: "coverage", label: "Coverage", value: metrics.coverage_ratio, color: "#7eb8c9" },
              { id: "uncertainty", label: "Uncertainty", value: metrics.uncertainty_index, color: "#d36b4f" },
              { id: "confidence", label: "Confidence", value: metrics.confidence, color: "#e2c27a" },
            ]}
          />
        </article>
      </div>

      <div className="analytics-columns">
        <article>
          <h3>Entities</h3>
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Distance</th>
                <th>Displacement</th>
                <th>Speed</th>
                <th>Moving</th>
              </tr>
            </thead>
            <tbody>
              {metrics.entities.map((entity) => {
                const track = tracks.find((item) => item.id === entity.entity_id);
                return (
                  <tr
                    key={entity.entity_id}
                    className={entity.entity_id === selectedEntityId ? "selected" : undefined}
                    onClick={() => onSelectEntity(entity.entity_id)}
                  >
                    <td>
                      {track?.name ?? entity.entity_id}
                      <span>{track?.entityType}</span>
                    </td>
                    <td>{metricText(entity.distance_m, 0)} m</td>
                    <td>{metricText(entity.displacement_m, 0)} m</td>
                    <td>{metricText(entity.average_speed_mps, 2)}</td>
                    <td>{entity.moving ? "Yes" : "No"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </article>
        <article>
          <h3>Events</h3>
          {result.events.length === 0 ? <p className="muted">This run recorded no events.</p> : null}
          <ul className="event-list">
            {result.events.map((event, index) => (
              <li key={`${event.event_type}-${event.time_s}-${index}`}>
                <button
                  type="button"
                  className={index === selectedEventIndex ? "event-item selected" : "event-item"}
                  onClick={() => onSelectEvent(index)}
                >
                  <strong>{event.event_type.replaceAll("_", " ")}</strong>
                  <span>
                    {formatClock(event.time_s)} · {event.message}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {runs.length > 1 ? (
            <label className="run-switch">
              Show run on globe
              <select value={result.simulation_id} onChange={(event) => onSelectRun(event.target.value)}>
                {runs.map((run) => (
                  <option key={run.simulation_id} value={run.simulation_id}>
                    {run.metadata.scenario_name} · {run.metrics.event_count} events · seed {run.configuration.seed}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </article>
      </div>

      <article className="compare-block">
        <h3>Run comparison</h3>
        {compare ? (
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Current</th>
                <th>Other</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Scenario", result.metadata.scenario_name, compare.metadata.scenario_name],
                  ["Steps", String(metrics.step_count), String(compare.metrics.step_count)],
                  ["Events", String(metrics.event_count), String(compare.metrics.event_count)],
                  ["Distance (m)", metricText(metrics.total_distance_m, 0), metricText(compare.metrics.total_distance_m, 0)],
                  ["Avg speed", metricText(metrics.mean_speed_mps, 2), metricText(compare.metrics.mean_speed_mps, 2)],
                  ["Activity", metricText(metrics.activity_ratio, 2), metricText(compare.metrics.activity_ratio, 2)],
                  ["Coverage", metricText(metrics.coverage_ratio, 2), metricText(compare.metrics.coverage_ratio, 2)],
                  ["Uncertainty", metricText(metrics.uncertainty_index, 3), metricText(compare.metrics.uncertainty_index, 3)],
                  ["Confidence", metricText(metrics.confidence, 3), metricText(compare.metrics.confidence, 3)],
                ] as const
              ).map(([label, current, other]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{current}</td>
                  <td>{other}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Run a second scenario or seed, then choose it under Compare. Session history only; nothing is stored in a database.</p>
        )}
      </article>
    </section>
  );
}
