"use client";

import type { ChhayaWindow } from "@/lib/types";
import { formatTimeLabel, formatTimeShort, type TimezoneMode } from "@/lib/chhaya-demo";

type Props = {
  window: ChhayaWindow | null;
  isOpen: boolean;
  onClose: () => void;
  timezone: TimezoneMode;
};

const riskColor: Record<string, string> = {
  HIGH: "#d36b4f",
  MEDIUM: "#e8ad4a",
  EMISSION: "#b49bd2",
  LOW: "#79b8cc",
};

export default function WhyRatingPanel({ window, isOpen, onClose, timezone }: Props) {
  if (!isOpen || !window) return null;

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="why-rating-drawer" aria-label="Why this rating explainability analysis">
        <div className="drawer-heading">
          <div>
            <small>EXPOSURE EXPLAINABILITY</small>
            <h2>Why this rating</h2>
          </div>
          <button onClick={onClose} aria-label="Close explainability panel">×</button>
        </div>

        <div className="drawer-content why-drawer-content">
          {/* Satellite & Pass Header */}
          <div className="why-header-card">
            <div className="why-header-top">
              <div>
                <h3>{window.satellite}</h3>
                <span className="why-sensor-tag">{window.sensor} SENSOR</span>
              </div>
              <span
                className="why-risk-badge"
                style={{ background: riskColor[window.risk] || "#70b58b" }}
              >
                {window.risk} RISK
              </span>
            </div>

            <div className="why-source-meta">
              <span className="spec-badge badge-computed">Pass: {window.pass_confidence}</span>
              <span className={`spec-badge ${window.spec_confidence === "Computed" ? "badge-computed" : "badge-estimated"}`}>
                Specs: {window.spec_confidence}
              </span>
              {window.reach_km !== undefined && (
                <span className={`spec-badge ${window.reach_confidence === "Published" ? "badge-computed" : window.reach_confidence === "Estimated" ? "badge-estimated" : "badge-unverified"}`}>
                  Reach: {window.reach_km} km ({window.reach_confidence || "Unverified"})
                </span>
              )}
              {window.source && <small className="why-source-text">Source: {window.source}</small>}
            </div>
          </div>

          {/* Pass Geometry & Environment Metrics */}
          <div className="why-metrics-grid">
            <article className="why-metric-item">
              <div className="metric-header">
                <small>Peak elevation</small>
                <span className="source-pill computed-pill">Computed</span>
              </div>
              <strong>{window.peak_elevation_deg !== undefined ? `${window.peak_elevation_deg}°` : "—"}</strong>
              <span>Min threshold: {window.min_elevation_deg ?? "—"}°</span>
            </article>

            <article className="why-metric-item">
              <div className="metric-header">
                <small>Sun elevation (at peak)</small>
                <span className="source-pill computed-pill">Computed</span>
              </div>
              <strong>{window.sun_alt_deg !== undefined ? `${window.sun_alt_deg}°` : "—"}</strong>
              <span>{window.sun_alt_deg !== undefined && window.sun_alt_deg >= 5 ? "Daylight (>= 5°)" : "Night (< 5°)"}</span>
            </article>

            <article className="why-metric-item">
              <div className="metric-header">
                <small>Cloud cover forecast</small>
                <span className="source-pill estimated-pill">Forecast</span>
              </div>
              <strong>{window.cloud_pct !== null && window.cloud_pct !== undefined ? `${window.cloud_pct}%` : "Unknown"}</strong>
              <span>Open-Meteo hourly model</span>
            </article>

            <article className="why-metric-item">
              <div className="metric-header">
                <small>Slant range distance</small>
                <span className="source-pill computed-pill">Computed</span>
              </div>
              <strong>{window.slant_range_km !== undefined ? `${window.slant_range_km} km` : "—"}</strong>
              <span>Topocentric line-of-sight</span>
            </article>

            <article className="why-metric-item">
              <div className="metric-header">
                <small>Effective ground resolution (GSD)</small>
                <span className="source-pill estimated-pill">Estimated</span>
              </div>
              <strong>{window.gsd_eff_m !== null && window.gsd_eff_m !== undefined ? `~${window.gsd_eff_m} m` : "Unpublished / SAR"}</strong>
              <span>Degraded by slant geometry</span>
            </article>

            <article className="why-metric-item">
              <div className="metric-header">
                <small>Pass duration & uncertainty</small>
                <span className="source-pill computed-pill">Computed</span>
              </div>
              <strong>{window.duration_s !== undefined ? `${Math.floor(window.duration_s / 60)}m ${window.duration_s % 60}s` : "—"}</strong>
              <span>Margin: ±{window.uncertainty_s}s</span>
            </article>

            {window.ground_distance_km !== undefined && (
              <article className="why-metric-item">
                <div className="metric-header">
                  <small>Ground distance to subpoint</small>
                  <span className={`source-pill ${(window.reach_confidence || "Estimated").toLowerCase()}-pill`}>
                    {window.reach_confidence || "Model"}
                  </span>
                </div>
                <strong>{window.ground_distance_km} km</strong>
                <span>Sensor reach: {window.reach_km ?? "—"} km ({window.reach_basis || "assumption"})</span>
              </article>
            )}
          </div>

          {/* Timing in IST and UTC */}
          <div className="why-timing-box">
            <h4>Window interval</h4>
            <div className="timing-row">
              <span>Start:</span>
              <strong>{formatTimeLabel(window.start_utc, timezone)}</strong>
              <small>({formatTimeShort(window.start_utc, timezone === "IST" ? "UTC" : "IST")} {timezone === "IST" ? "UTC" : "IST"})</small>
            </div>
            {window.peak_utc && (
              <div className="timing-row">
                <span>Peak:</span>
                <strong>{formatTimeLabel(window.peak_utc, timezone)}</strong>
              </div>
            )}
            <div className="timing-row">
              <span>End:</span>
              <strong>{formatTimeLabel(window.end_utc, timezone)}</strong>
              <small>({formatTimeShort(window.end_utc, timezone === "IST" ? "UTC" : "IST")} {timezone === "IST" ? "UTC" : "IST"})</small>
            </div>
          </div>

          {/* Explainability Rule Text */}
          <div className="why-rule-text-box">
            <small>GOVERNING CLASSIFICATION RULE</small>
            <p className="rule-text-quote">
              {window.rule_text || window.advisory?.text || "Classified according to public geometric visibility rules."}
            </p>
            {window.reach_source && (
              <small className="why-source-link">
                Reach basis reference:{" "}
                <a href={window.reach_source} target="_blank" rel="noopener noreferrer">
                  {window.reach_basis || window.reach_source}
                </a>
              </small>
            )}
          </div>

          {/* Counterfactuals List: What would change this */}
          {window.would_change_if && window.would_change_if.length > 0 && (
            <div className="why-counterfactuals-box">
              <small>DETERMINISTIC SENSITIVITY (COUNTERFACTUALS)</small>
              <h4>What would change this rating?</h4>
              <div className="counterfactual-list">
                {window.would_change_if.map((cf, idx) => (
                  <div key={idx} className="counterfactual-item">
                    <div className="cf-condition">
                      <span className="cf-arrow">IF</span>
                      <span>{cf.condition}</span>
                    </div>
                    <div className="cf-outcome">
                      <span className="cf-arrow">→ BECOMES</span>
                      <strong>{cf.becomes}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="panel-disclaimer">
            Advisory explainability for human planning. Geometric model shows what CAN observe a site, not operational tasking or confirmed collection.
          </p>
        </div>
      </aside>
    </div>
  );
}
