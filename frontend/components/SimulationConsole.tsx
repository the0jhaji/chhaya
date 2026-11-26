"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AnalyticsDashboard from "@/components/AnalyticsDashboard";
import AdvisoryPanel from "@/components/AdvisoryPanel";
import DetailPanel from "@/components/DetailPanel";
import PlaybackBar from "@/components/PlaybackBar";
import ScenarioPanel from "@/components/ScenarioPanel";
import { ApiError, getHealth, getScenario, listScenarios, runAndLoadSimulation } from "@/lib/api";
import { snapshotAt } from "@/lib/playback";
import type { Scenario, ScenarioSummary, SimulationResult } from "@/lib/types";

const CesiumGlobe = dynamic(() => import("@/components/CesiumGlobe"), {
  ssr: false,
  loading: () => (
    <div className="globe-root">
      <div className="globe-status">Loading globe…</div>
    </div>
  ),
});

export default function SimulationConsole() {
  const [backend, setBackend] = useState("Checking backend…");
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingScenario, setLoadingScenario] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState("");
  const [step, setStep] = useState("");
  const [seed, setSeed] = useState("42");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [timeS, setTimeS] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedEventIndex, setSelectedEventIndex] = useState<number | null>(null);
  const [runs, setRuns] = useState<SimulationResult[]>([]);
  const [compareId, setCompareId] = useState("");
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const scenarioRequestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const health = await getHealth();
        if (!cancelled) setBackend(health.status === "ok" ? "Backend connected" : "Backend response received");
        const items = await listScenarios();
        if (cancelled) return;
        setScenarios(items);
        if (items[0]) await openScenario(items[0].id);
      } catch (cause) {
        if (!cancelled) {
          setBackend("Backend unavailable");
          setError(cause instanceof Error ? cause.message : "Could not load scenarios.");
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // The first scenario is opened once, after the list returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openScenario = useCallback(async (scenarioId: string, preserveRun = false) => {
    const requestId = ++scenarioRequestId.current;
    setLoadingScenario(true);
    setError(null);
    setPlaying(false);
    if (!preserveRun) {
      setScenario(null);
      setResult(null);
      setTimeS(0);
      setSelectedEntityId(null);
      setSelectedEventIndex(null);
    }
    try {
      const detail = await getScenario(scenarioId);
      if (requestId !== scenarioRequestId.current) return;
      setScenario(detail);
      setDuration(String(detail.duration_seconds));
      setStep(String(detail.step_seconds));
    } catch (cause) {
      if (requestId !== scenarioRequestId.current) return;
      setError(cause instanceof Error ? cause.message : "Could not load the scenario.");
    } finally {
      if (requestId === scenarioRequestId.current) setLoadingScenario(false);
    }
  }, []);

  useEffect(() => {
    if (!playing || !result) return;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const delta = (now - last) / 1000;
      last = now;
      setTimeS((current) => Math.min(result.clock_end_s, current + delta * speed));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, result, speed]);

  useEffect(() => {
    if (playing && result && timeS >= result.clock_end_s) setPlaying(false);
  }, [playing, result, timeS]);

  const frame = useMemo(() => {
    if (!result) return [];
    return snapshotAt(result.snapshots, timeS)?.entities ?? [];
  }, [result, timeS]);

  const selectedEntity = frame.find((entity) => entity.id === selectedEntityId) ?? null;
  const simulationState = !result ? "No run" : playing ? "Playing" : timeS >= result.clock_end_s ? "Complete" : "Paused";

  function selectEntity(entityId: string | null) {
    setSelectedEntityId(entityId);
    setSelectedEventIndex(null);
  }

  async function handleRun() {
    if (!scenario) return;
    const durationSeconds = Number(duration);
    const stepSeconds = Number(step);
    const seedValue = Number(seed);
    if (!Number.isInteger(durationSeconds) || !Number.isInteger(stepSeconds) || !Number.isInteger(seedValue)) {
      setError("Duration, step, and seed must be whole numbers.");
      return;
    }
    if (stepSeconds > durationSeconds || durationSeconds % stepSeconds !== 0) {
      setError("Duration must be divisible by the time step.");
      return;
    }
    if (durationSeconds / stepSeconds > 500) {
      setError("That configuration is over 500 steps. Use a larger step or a shorter duration.");
      return;
    }
    setRunning(true);
    setError(null);
    setPlaying(false);
    try {
      const stored = await runAndLoadSimulation({
        scenarioId: scenario.id,
        durationSeconds,
        stepSeconds,
        seed: seedValue,
      });
      setResult(stored);
      setRuns((current) => [stored, ...current.filter((item) => item.simulation_id !== stored.simulation_id)].slice(0, 6));
      setTimeS(0);
      setSelectedEntityId(stored.snapshots[0]?.entities[0]?.id ?? null);
      setSelectedEventIndex(null);
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : "Simulation failed.";
      setError(message);
    } finally {
      setRunning(false);
    }
  }

  function handlePlay() {
    if (!result) return;
    if (timeS >= result.clock_end_s) setTimeS(0);
    setPlaying(true);
  }

  function handleSelectEvent(index: number) {
    const event = result?.events[index];
    if (!event) return;
    setSelectedEventIndex(index);
    setTimeS(event.time_s);
    setPlaying(false);
    setSelectedEntityId(event.entity_ids[0] ?? null);
  }

  async function focusRun(simulationId: string) {
    const chosen = runs.find((item) => item.simulation_id === simulationId);
    if (!chosen) return;
    setResult(chosen);
    setTimeS(0);
    setPlaying(false);
    setSelectedEventIndex(null);
    setSelectedEntityId(chosen.snapshots[0]?.entities[0]?.id ?? null);
    if (scenario?.id !== chosen.scenario_id) await openScenario(chosen.scenario_id, true);
  }

  return (
    <main className={analyticsOpen ? "app-shell analytics-open" : "app-shell"}>
      <header className="top-bar">
        <div>
          <p className="eyebrow">Synthetic simulation</p>
          <h1>CHHAYA</h1>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="backend-chip primary-action"
            onClick={() => setAnalyticsOpen((open) => !open)}
            aria-expanded={analyticsOpen}
          >
            {analyticsOpen ? "Close insights" : "Analytics & AI insights"}
          </button>
          <p className={backend === "Backend connected" ? "backend-chip backend-connected" : "backend-chip backend-disconnected"}>
            {backend}
          </p>
          <p className="backend-chip simulation-status">{scenario?.name ?? "Loading scenario"} · {simulationState}</p>
        </div>
      </header>
      <CesiumGlobe
        scenario={scenario}
        snapshots={result?.snapshots ?? []}
        frame={frame}
        events={result?.events ?? []}
        activeTimeS={timeS}
        selectedEntityId={selectedEntityId}
        selectedEventIndex={selectedEventIndex}
        onSelectEntity={selectEntity}
        onSelectEvent={handleSelectEvent}
      />
      <ScenarioPanel
        scenarios={scenarios}
        scenario={scenario}
        loadingList={loadingList}
        loadingScenario={loadingScenario}
        running={running}
        error={error}
        duration={duration}
        step={step}
        seed={seed}
        selectedEntityId={selectedEntityId}
        onSelect={(id) => void openScenario(id)}
        onSelectEntity={selectEntity}
        onDuration={setDuration}
        onStep={setStep}
        onSeed={setSeed}
        onRun={() => void handleRun()}
      />
      {!analyticsOpen ? (
        <DetailPanel
          entity={selectedEntity}
          events={result?.events ?? []}
          selectedEventIndex={selectedEventIndex}
          onSelectEvent={handleSelectEvent}
        />
      ) : null}
      <PlaybackBar
        enabled={Boolean(result)}
        playing={playing}
        timeS={timeS}
        durationS={result?.clock_end_s ?? 0}
        speed={speed}
        events={result?.events ?? []}
        selectedEventIndex={selectedEventIndex}
        onPlay={handlePlay}
        onPause={() => setPlaying(false)}
        onRestart={() => {
          setTimeS(0);
          setPlaying(true);
        }}
        onSeek={(value) => {
          setPlaying(false);
          setTimeS(value);
        }}
        onSpeed={setSpeed}
        onSelectEvent={handleSelectEvent}
      />
      {analyticsOpen ? (
        <>
          <AnalyticsDashboard
            result={result}
            runs={runs}
            compareId={compareId}
            timeS={timeS}
            selectedEntityId={selectedEntityId}
            selectedEventIndex={selectedEventIndex}
            onSelectEntity={selectEntity}
            onSelectEvent={handleSelectEvent}
            onSelectRun={(simulationId) => void focusRun(simulationId)}
            onCompare={setCompareId}
          />
          <AdvisoryPanel result={result} />
        </>
      ) : null}
    </main>
  );
}
