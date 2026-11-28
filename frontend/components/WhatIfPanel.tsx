"use client";

import React from "react";
import type { WhatIfResult } from "@/lib/types";

type Props = {
  isActive: boolean;
  onToggleActive: (active: boolean) => void;
  satellite: string;
  onSelectSatellite: (sat: string) => void;
  deltaA: number;
  onChangeDeltaA: (val: number) => void;
  reachKm: number;
  onChangeReachKm: (val: number) => void;
  loading: boolean;
  result: WhatIfResult | null;
  error: string | null;
  onReset: () => void;
  availableSatellites: { name: string; sensor: string; defaultReach: number; minReach: number; maxReach: number }[];
};

export default function WhatIfPanel({
  isActive,
  onToggleActive,
  satellite,
  onSelectSatellite,
  deltaA,
  onChangeDeltaA,
  reachKm,
  onChangeReachKm,
  loading,
  result,
  error,
  onReset,
  availableSatellites,
}: Props) {
  const currentSatMeta = availableSatellites.find((s) => s.name === satellite) || availableSatellites[0];

  return (
    <section className="whatif-panel" aria-label="Hypothetical what-if orbit and sensor reach illustration">
      <div className="whatif-header">
        <div className="whatif-title-row">
          <small>HYPOTHETICAL MODELING</small>
          <h3>What-If Orbit & Reach</h3>
        </div>
        <div className="whatif-toggle-wrap">
          <span className="hypothetical-badge">Hypothetical</span>
          <label className="whatif-switch-label">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => onToggleActive(e.target.checked)}
              aria-label="Toggle What-If simulation mode"
            />
            <span className="whatif-switch-track" />
          </label>
        </div>
      </div>

      <p className="whatif-note">
        Illustration only. Does not predict any real maneuver.
      </p>

      {isActive && (
        <div className="whatif-body">
          {/* Satellite Selector */}
          <label className="control-label">
            Target satellite
            <select
              value={satellite}
              onChange={(e) => onSelectSatellite(e.target.value)}
              disabled={loading}
              className="whatif-select"
            >
              {availableSatellites.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.sensor}) · Reach {s.defaultReach} km
                </option>
              ))}
            </select>
          </label>

          {/* Orbit Shift Slider */}
          <div className="whatif-slider-group">
            <div className="slider-header">
              <span>Semi-major axis shift (Δa)</span>
              <strong>{deltaA > 0 ? `+${deltaA}` : deltaA} km</strong>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              step={1}
              value={deltaA}
              onChange={(e) => onChangeDeltaA(Number(e.target.value))}
              className="whatif-slider"
              aria-label="Orbit semi-major axis shift delta in kilometers"
            />
            <div className="slider-labels">
              <span>-50 km (lower / faster)</span>
              <span>0 km</span>
              <span>+50 km (higher / slower)</span>
            </div>
          </div>

          {/* Sensor Reach Slider */}
          <div className="whatif-slider-group">
            <div className="slider-header">
              <span>Sensor ground reach override</span>
              <strong>{reachKm} km</strong>
            </div>
            <input
              type="range"
              min={currentSatMeta?.minReach ?? 50}
              max={currentSatMeta?.maxReach ?? 600}
              step={5}
              value={reachKm}
              onChange={(e) => onChangeReachKm(Number(e.target.value))}
              className="whatif-slider"
              aria-label="Sensor ground reach in kilometers"
            />
            <div className="slider-labels">
              <span>{currentSatMeta?.minReach ?? 50} km</span>
              <span>Default: {currentSatMeta?.defaultReach ?? 250} km</span>
              <span>{currentSatMeta?.maxReach ?? 600} km</span>
            </div>
          </div>

          {/* Actions & Status */}
          <div className="whatif-actions">
            <button
              type="button"
              className="whatif-reset-btn"
              onClick={onReset}
              disabled={loading && deltaA === 0 && reachKm === (currentSatMeta?.defaultReach ?? 250)}
            >
              ↺ Reset to baseline
            </button>
            {loading && <span className="whatif-loading-indicator">Computing hypothetical…</span>}
          </div>

          {error && <p className="whatif-error" role="alert">{error}</p>}

          {/* Diff Metrics Card */}
          {result?.diff && (
            <div className="whatif-diff-card">
              <div className="diff-card-title">
                <small>SCENARIO IMPACT SUMMARY</small>
                <span>Score delta: <strong>{result.diff.score_delta > 0 ? `+${result.diff.score_delta.toFixed(3)}` : result.diff.score_delta.toFixed(3)}</strong></span>
              </div>
              <div className="diff-grid">
                <div className="diff-item">
                  <small>Exposure score</small>
                  <strong>
                    {result.baseline.exposure_score.toFixed(3)} → {result.scenario.exposure_score.toFixed(3)}
                  </strong>
                </div>
                <div className="diff-item">
                  <small>Quiet hours</small>
                  <strong>
                    {result.baseline.quiet_hours}h → {result.scenario.quiet_hours}h (
                    {result.diff.quiet_hours_delta > 0 ? `+${result.diff.quiet_hours_delta}` : result.diff.quiet_hours_delta}h)
                  </strong>
                </div>
                <div className="diff-item">
                  <small>Window shift (median)</small>
                  <strong>
                    {result.diff.windows_shifted_s > 0 ? `+${result.diff.windows_shifted_s}` : result.diff.windows_shifted_s}s
                  </strong>
                </div>
                <div className="diff-item">
                  <small>Passes delta</small>
                  <strong>
                    +{result.diff.windows_added} / -{result.diff.windows_removed}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
