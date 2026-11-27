"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { planRouteExposure } from "@/lib/api";
import type { RouteCandidate, RouteResponse, RouteSamplePoint, RouteWaypoint } from "@/lib/types";
import { formatTimeLabel, formatTimeShort, PRESET_ROUTES, type PresetRoute, type TimezoneMode } from "@/lib/chhaya-demo";

type Props = {
  timezone: TimezoneMode;
  onSelectDeparture: (departureUtc: string, points: RouteSamplePoint[]) => void;
  selectedDepartureUtc: string | null;
  onTimeScrub: (timeMs: number | null) => void;
  routeWaypoints: RouteWaypoint[];
  setRouteWaypoints: (wps: RouteWaypoint[]) => void;
  isAddingWaypoints: boolean;
  setIsAddingWaypoints: (adding: boolean) => void;
  onRouteResultChange: (result: RouteResponse | null) => void;
};

const riskColor: Record<string, string> = {
  HIGH: "#d36b4f",
  MEDIUM: "#e8ad4a",
  EMISSION: "#b49bd2",
  LOW: "#79b8cc",
  QUIET: "#70b58b",
};

export default function RoutePlannerPanel({
  timezone,
  onSelectDeparture,
  selectedDepartureUtc,
  onTimeScrub,
  routeWaypoints,
  setRouteWaypoints,
  isAddingWaypoints,
  setIsAddingWaypoints,
  onRouteResultChange,
}: Props) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>("delhi-jaipur");
  const [speedKmh, setSpeedKmh] = useState<number>(60);
  const [searchHours, setSearchHours] = useState<number>(24);
  const [emitting, setEmitting] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RouteResponse | null>(null);
  const [howItWorksOpen, setHowItWorksOpen] = useState<boolean>(false);

  // Scrubber percentage (0 to 100)
  const [scrubberProgress, setScrubberProgress] = useState<number>(0);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Active departure record
  const activeCandidate: RouteCandidate | null = useMemo(() => {
    if (!result) return null;
    if (selectedDepartureUtc) {
      const match = result.candidates.find((c) => c.depart_utc === selectedDepartureUtc);
      if (match) return match;
    }
    return result.best;
  }, [result, selectedDepartureUtc]);

  // Execute Route Exposure Calculation
  const runPlanning = async (wps: RouteWaypoint[], speed: number, hours: number, emit: boolean) => {
    if (wps.length < 2) {
      setError("Please specify at least 2 waypoints.");
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const res = await planRouteExposure(
        {
          waypoints: wps,
          speed_kmh: speed,
          search_hours: hours,
          step_min: 15,
          emitting: emit,
        },
        controller.signal,
      );
      setResult(res);
      onRouteResultChange(res);
      onSelectDeparture(res.best.depart_utc, res.best.points);
      setScrubberProgress(0);
      onTimeScrub(new Date(res.best.depart_utc).getTime());
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Route exposure planning failed.");
    } finally {
      setLoading(false);
    }
  };

  // Initial calculation on mount
  useEffect(() => {
    void runPlanning(routeWaypoints, speedKmh, searchHours, emitting);
    return () => {
      abortControllerRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle Preset Selection
  const handleSelectPreset = (preset: PresetRoute) => {
    setSelectedPresetId(preset.id);
    setRouteWaypoints(preset.waypoints);
    setIsAddingWaypoints(false);
    void runPlanning(preset.waypoints, speedKmh, searchHours, emitting);
  };

  // Handle Candidate Bar Click
  const handleSelectCandidate = (candidate: RouteCandidate) => {
    onSelectDeparture(candidate.depart_utc, candidate.points);
    setScrubberProgress(0);
    onTimeScrub(new Date(candidate.depart_utc).getTime());
  };

  // Handle Scrubber Change
  const handleScrubChange = (pct: number) => {
    setScrubberProgress(pct);
    if (!activeCandidate || !activeCandidate.points.length) return;
    const startMs = new Date(activeCandidate.points[0].eta_utc).getTime();
    const endMs = new Date(activeCandidate.points[activeCandidate.points.length - 1].eta_utc).getTime();
    const currentMs = startMs + (pct / 100) * (endMs - startMs);
    onTimeScrub(currentMs);
  };

  // Calculate Transit Duration String
  const durationStr = useMemo(() => {
    if (!result) return "—";
    const hours = result.route_summary.duration_hours;
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }, [result]);

  return (
    <section className="route-planner-panel" aria-label="Route Exposure Planner">
      {/* Route Planner Header & Badges */}
      <div className="route-header-strip">
        <span className="route-mode-badge">ROUTE EXPOSURE PLANNER</span>
        <div className="route-freshness-chips">
          {result?.freshness?.cloud_sources?.map((src) => (
            <span key={src} className={`badge-chip ${src === "LIVE" ? "badge-live" : "badge-cached"}`}>
              CLOUD {src}
            </span>
          ))}
          <span className="badge-chip badge-cached">TLE SGP4</span>
          {result?.timing_ms !== undefined && (
            <span className="timing-chip">{result.timing_ms} ms</span>
          )}
        </div>
      </div>

      {/* Preset Routes Selector */}
      <div className="route-section">
        <label className="route-section-label">Civilian Indian Route Presets</label>
        <div className="route-preset-pills">
          {PRESET_ROUTES.map((p) => (
            <button
              key={p.id}
              className={`preset-pill ${selectedPresetId === p.id ? "preset-pill-active" : ""}`}
              onClick={() => handleSelectPreset(p)}
              disabled={loading}
              title={p.description}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* Controls: Speed, Search Window, Emitting, Waypoints */}
      <div className="route-controls-box">
        <div className="route-control-row">
          <div className="control-item">
            <label htmlFor="speed-slider">
              Speed: <strong>{speedKmh} km/h</strong>
            </label>
            <input
              id="speed-slider"
              type="range"
              min="20"
              max="120"
              step="5"
              value={speedKmh}
              onChange={(e) => setSpeedKmh(Number(e.target.value))}
              disabled={loading}
            />
          </div>

          <div className="control-item">
            <label htmlFor="window-select">Search horizon</label>
            <select
              id="window-select"
              value={searchHours}
              onChange={(e) => setSearchHours(Number(e.target.value))}
              disabled={loading}
            >
              <option value="12">12 hours</option>
              <option value="24">24 hours (default)</option>
              <option value="36">36 hours</option>
              <option value="48">48 hours</option>
            </select>
          </div>
        </div>

        <div className="route-control-row">
          <label className="toggle-label" htmlFor="emitting-toggle">
            <input
              id="emitting-toggle"
              type="checkbox"
              checked={emitting}
              onChange={(e) => setEmitting(e.target.checked)}
              disabled={loading}
            />
            <span>Vehicle actively transmitting RF / Radar emissions</span>
          </label>
        </div>

        {/* Waypoint actions */}
        <div className="route-waypoint-actions">
          <div className="waypoint-meta">
            <span>
              <strong>{routeWaypoints.length}</strong> waypoints
              {result ? ` · ${result.route_summary.total_distance_km} km` : ""}
            </span>
            {isAddingWaypoints && (
              <span className="adding-hint">· Click globe to place waypoint</span>
            )}
          </div>
          <div className="waypoint-buttons">
            <button
              className={`small-btn ${isAddingWaypoints ? "small-btn-active" : ""}`}
              onClick={() => setIsAddingWaypoints(!isAddingWaypoints)}
              title="Click on the 3D globe to add waypoints"
            >
              {isAddingWaypoints ? "Done placing" : "+ Add via globe"}
            </button>
            <button
              className="small-btn"
              onClick={() => {
                const def = PRESET_ROUTES.find((p) => p.id === selectedPresetId) ?? PRESET_ROUTES[0];
                setRouteWaypoints(def.waypoints);
                setIsAddingWaypoints(false);
                void runPlanning(def.waypoints, speedKmh, searchHours, emitting);
              }}
              title="Reset to default route waypoints"
            >
              Reset
            </button>
            <button
              className="primary-button plan-route-btn"
              onClick={() => void runPlanning(routeWaypoints, speedKmh, searchHours, emitting)}
              disabled={loading}
            >
              {loading ? "Modeling route exposure…" : "Plan departure"}
            </button>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="skeleton-cards">
          <div className="skeleton-card skeleton" style={{ height: "110px" }} />
          <div className="skeleton-card skeleton" style={{ height: "90px" }} />
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="inline-error" role="alert">
          Route planning error: {error}
          <button onClick={() => void runPlanning(routeWaypoints, speedKmh, searchHours, emitting)}>Retry</button>
        </div>
      )}

      {/* Result View */}
      {result && !loading && (
        <>
          {/* Hero Card */}
          <article className="route-hero-card">
            <div className="route-hero-top">
              <div>
                <small>RECOMMENDED DEPARTURE</small>
                <h2>{formatTimeLabel(result.best.depart_utc, timezone)}</h2>
              </div>
              <div className="route-hero-score">
                <small>Route score</small>
                <strong>{result.best.score}<em>/100</em></strong>
              </div>
            </div>

            {result.meaningful ? (
              <div className="route-win-banner">
                <span className="win-badge">OPTIMAL WINDOW</span>
                <p>
                  Departing at {formatTimeShort(result.best.depart_utc, timezone)} reduces modeled exposure by{" "}
                  <strong>{result.improvement_vs_now} points</strong> vs departing now, and by{" "}
                  <strong>{result.improvement_vs_mean} points</strong> vs average.
                </p>
              </div>
            ) : (
              <div className="route-flat-banner">
                <span className="flat-badge">DEPARTURE INSENSITIVE</span>
                <p>{result.note}</p>
              </div>
            )}

            <div className="route-baseline-grid">
              <article>
                <small>Departing Now</small>
                <strong>{result.baselines.depart_now}</strong>
              </article>
              <article>
                <small>Average Score</small>
                <strong>{result.baselines.mean}</strong>
              </article>
              <article>
                <small>Transit Duration</small>
                <strong>{durationStr}</strong>
              </article>
              <article>
                <small>Sample Points</small>
                <strong>{result.route_summary.sample_point_count}</strong>
              </article>
            </div>
          </article>

          {/* Interactive Departure Chart */}
          <section className="route-chart-section">
            <div className="section-title">
              <div>
                <small>CANDIDATE DEPARTURE HORIZON</small>
                <h3>Route score vs departure time</h3>
              </div>
              <span className="chart-tip">Click bar to inspect departure</span>
            </div>

            <div className="departure-bar-chart" role="region" aria-label="Route score by departure time">
              {result.candidates.map((c) => {
                const isBest = c.depart_utc === result.best.depart_utc;
                const isSelected = activeCandidate && c.depart_utc === activeCandidate.depart_utc;
                const barHeight = Math.max(8, Math.min(100, c.score));
                const barColor =
                  c.score >= 50
                    ? riskColor.HIGH
                    : c.score >= 25
                    ? riskColor.MEDIUM
                    : c.score > 0
                    ? riskColor.LOW
                    : riskColor.QUIET;

                return (
                  <button
                    key={c.depart_utc}
                    className={`chart-bar-btn ${isSelected ? "bar-selected" : ""} ${isBest ? "bar-best" : ""}`}
                    onClick={() => handleSelectCandidate(c)}
                    title={`${formatTimeLabel(c.depart_utc, timezone)} · Score: ${c.score}/100${isBest ? " (Best)" : ""}`}
                    aria-label={`Select departure ${formatTimeShort(c.depart_utc, timezone)}, score ${c.score}`}
                  >
                    <div className="bar-fill" style={{ height: `${barHeight}%`, background: barColor }} />
                    {isBest && <span className="bar-best-indicator">★</span>}
                  </button>
                );
              })}
            </div>
            <div className="chart-axis-labels">
              <span>{formatTimeShort(result.candidates[0].depart_utc, timezone)}</span>
              <span>{formatTimeShort(result.candidates[Math.floor(result.candidates.length / 2)].depart_utc, timezone)}</span>
              <span>{formatTimeShort(result.candidates[result.candidates.length - 1].depart_utc, timezone)}</span>
            </div>
          </section>

          {/* Per-Segment Exposure Strip */}
          {activeCandidate && (
            <section className="route-segments-section">
              <div className="section-title">
                <div>
                  <small>ROUTE EXPOSURE BREAKDOWN</small>
                  <h3>
                    Segments for departure: {formatTimeLabel(activeCandidate.depart_utc, timezone)}
                  </h3>
                </div>
                <span className="score-pill">Score: {activeCandidate.score}/100</span>
              </div>

              {/* Worst segment highlight */}
              {activeCandidate.worst_segment && activeCandidate.worst_segment.exposure > 0 && (
                <div className="worst-segment-card">
                  <div className="worst-badge">CRITICAL EXPOSURE SEGMENT</div>
                  <div className="worst-details">
                    <span>
                      Km {activeCandidate.worst_segment.from_km} → {activeCandidate.worst_segment.to_km}
                    </span>
                    <strong style={{ color: riskColor[activeCandidate.worst_segment.risk] }}>
                      {activeCandidate.worst_segment.risk}
                    </strong>
                    {activeCandidate.worst_segment.satellite && (
                      <span className="worst-sat">
                        {activeCandidate.worst_segment.satellite} ({activeCandidate.worst_segment.sensor})
                      </span>
                    )}
                  </div>
                  {activeCandidate.worst_segment.advisory && (
                    <p className="worst-advisory">{activeCandidate.worst_segment.advisory.label}</p>
                  )}
                </div>
              )}

              {/* Checkpoint list */}
              <div className="segment-strip-list">
                {activeCandidate.points.map((pt) => (
                  <article key={pt.index} className="segment-card">
                    <div className="seg-meta">
                      <span className="seg-km">{pt.cum_dist_km} km</span>
                      <span className="seg-time">{formatTimeShort(pt.eta_utc, timezone)}</span>
                    </div>
                    <div className="seg-status">
                      <span className="seg-risk-badge" style={{ background: riskColor[pt.risk] ?? "#70b58b" }}>
                        {pt.risk}
                      </span>
                      <div className="seg-desc">
                        {pt.satellite ? (
                          <strong>
                            {pt.satellite} <em>({pt.sensor})</em>
                          </strong>
                        ) : (
                          <strong>Clear transit</strong>
                        )}
                        <small>{pt.advisory?.label ?? "No direct pass covering point"}</small>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Route Time Scrubber */}
          {activeCandidate && activeCandidate.points.length >= 2 && (
            <section className="route-scrubber-section">
              <div className="section-title">
                <div>
                  <small>INTERACTIVE TRANSIT SIMULATION</small>
                  <h3>Scrub vehicle progress on 3D globe</h3>
                </div>
                <span className="scrubber-pct">{scrubberProgress}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={scrubberProgress}
                onChange={(e) => handleScrubChange(Number(e.target.value))}
                className="route-scrubber-input"
              />
              <div className="scrubber-endpoints">
                <span>Start: {formatTimeShort(activeCandidate.points[0].eta_utc, timezone)}</span>
                <span>Arrival: {formatTimeShort(activeCandidate.points[activeCandidate.points.length - 1].eta_utc, timezone)}</span>
              </div>
            </section>
          )}

          {/* How This Works & Assumptions (Collapsible) */}
          <div className="how-it-works-box">
            <button
              className="how-it-works-toggle"
              onClick={() => setHowItWorksOpen(!howItWorksOpen)}
              aria-expanded={howItWorksOpen}
            >
              <span>How route exposure planning works</span>
              <span>{howItWorksOpen ? "▲" : "▼"}</span>
            </button>

            {howItWorksOpen && (
              <div className="how-it-works-content">
                <ol className="steps-list">
                  <li>
                    <strong>Sample the route:</strong> Polyline is sampled every ~25 km (up to 12 checkpoints) with cumulative travel time offsets based on planned speed.
                  </li>
                  <li>
                    <strong>Compute satellite visibility:</strong> SGP4 orbit propagation evaluates access windows and elevation angles for catalog satellites across the search horizon.
                  </li>
                  <li>
                    <strong>Classify access conditions:</strong> Cloud forecast sampled at representative route points and solar zenith angles classify optical and radar exposure risks.
                  </li>
                  <li>
                    <strong>Rank departure times:</strong> Evaluates candidate departures every 15 minutes, scores each by mean checkpoint exposure, and identifies the lowest exposure window.
                  </li>
                </ol>

                <div className="assumptions-box">
                  <strong>Assumptions & Safety Limits:</strong>
                  <ul>
                    <li>TLE Age Uncertainty: Propagation drift margin (~2.0 km/day) is included in coverage windows.</li>
                    <li>Estimated Sensor Specs: Optical field-of-view and SAR access limits are conservative public approximations.</li>
                    <li>Cloud Forecast: Sampled at up to 5 representative locations along the route to respect API limits.</li>
                    <li>Shows what CAN observe a route, not what IS observing. CHHAYA never tracks operational tasking.</li>
                    <li>A human decides all mission planning. Output is strictly advisory.</li>
                  </ul>
                </div>
              </div>
            )}
          </div>

          <p className="panel-disclaimer">{result.disclaimer}</p>
        </>
      )}
    </section>
  );
}
