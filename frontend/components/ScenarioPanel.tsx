"use client";

import type { Scenario, ScenarioSummary } from "@/lib/types";

type Props = {
  scenarios: ScenarioSummary[];
  scenario: Scenario | null;
  loadingList: boolean;
  loadingScenario: boolean;
  running: boolean;
  error: string | null;
  duration: string;
  step: string;
  seed: string;
  selectedEntityId: string | null;
  onSelect: (scenarioId: string) => void;
  onSelectEntity: (entityId: string) => void;
  onDuration: (value: string) => void;
  onStep: (value: string) => void;
  onSeed: (value: string) => void;
  onRun: () => void;
};

export default function ScenarioPanel({
  scenarios,
  scenario,
  loadingList,
  loadingScenario,
  running,
  error,
  duration,
  step,
  seed,
  selectedEntityId,
  onSelect,
  onSelectEntity,
  onDuration,
  onStep,
  onSeed,
  onRun,
}: Props) {
  return (
    <aside className="panel panel-left">
      <div className="panel-heading">
        <h2>Scenario</h2>
        <span>Synthetic</span>
      </div>
      {loadingList ? <p className="muted">Loading scenarios…</p> : null}
      {error ? <p className="banner">{error}</p> : null}
      <div className="scenario-list">
        {!loadingList && scenarios.length === 0 ? <p className="muted">No scenarios are available. Check that the backend is running correctly.</p> : null}
        {scenarios.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={loadingScenario || running}
            className={scenario?.id === item.id ? "scenario-item selected" : "scenario-item"}
            onClick={() => onSelect(item.id)}
          >
            <strong>{item.name}</strong>
            <span>
              {item.category} · {item.entity_count} entities
            </span>
          </button>
        ))}
      </div>
      {loadingScenario ? <p className="muted">Loading scenario…</p> : null}
      {scenario ? (
        <div className="scenario-detail">
          <p>{scenario.description}</p>
          <p className="muted">
            {scenario.environment.name}. {scenario.metadata.notes}
          </p>
          <ul>
            {scenario.entities.map((entity) => (
              <li key={entity.id}>
                <button type="button" className={selectedEntityId === entity.id ? "entity-choice selected" : "entity-choice"} onClick={() => onSelectEntity(entity.id)}>
                  {entity.name}<span>{entity.entity_type}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="fields">
            <label>
              Duration (s)
              <input type="number" min="1" max="86400" step="1" value={duration} inputMode="numeric" onChange={(event) => onDuration(event.target.value)} />
            </label>
            <label>
              Step (s)
              <input type="number" min="1" max="3600" step="1" value={step} inputMode="numeric" onChange={(event) => onStep(event.target.value)} />
            </label>
            <label>
              Seed
              <input type="number" min="0" max="2147483647" step="1" value={seed} inputMode="numeric" onChange={(event) => onSeed(event.target.value)} />
            </label>
          </div>
          <button type="button" className="run-button" onClick={onRun} disabled={running || loadingScenario}>
            {running ? "Running simulation…" : "Run simulation"}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
