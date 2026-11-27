"use client";

import { useEffect, useState } from "react";
import { getManeuvers } from "@/lib/api";
import type { ManeuverResponse } from "@/lib/types";

export default function ManeuverWatchView() {
  const [data, setData] = useState<ManeuverResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      try {
        const res = await getManeuvers(ctrl.signal);
        if (active) setData(res);
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Failed to load maneuver watch");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, []);

  if (loading) {
    return <div className="maneuver-loading">Loading orbit telemetry & maneuver watch...</div>;
  }

  if (error) {
    return <div className="maneuver-error">Error loading maneuver watch: {error}</div>;
  }

  return (
    <div className="maneuver-watch-container">
      <div className="maneuver-header">
        <div>
          <h3>Maneuver Watch & Orbital Drift Telemetry</h3>
          <p>
            Monitors consecutive orbital snapshots for semi-major axis a = (μ / n²)^(1/3), inclination,
            and eccentricity shifts. Flags potential propulsive retasking maneuvers when |Δa| ≥ 1.0 km
            (after rolling-median drift subtraction) or |Δ inclination| ≥ 0.01°.
          </p>
        </div>
        <div className="maneuver-threshold-badge">
          <span>Thresholds: |Δa| ≥ {data?.thresholds.delta_a_km ?? 1.0} km, |Δi| ≥ {data?.thresholds.delta_inc_deg ?? 0.01}°</span>
        </div>
      </div>

      <div className="maneuver-cards-grid">
        {data?.satellites.map((sat) => (
          <article
            key={sat.norad_id}
            className={`maneuver-card ${sat.maneuver_detected ? "maneuver-flagged" : "maneuver-normal"}`}
          >
            <div className="maneuver-card-top">
              <div>
                <h4>{sat.satellite}</h4>
                <small>NORAD CATNR: {sat.norad_id} • Sensor: {sat.sensor ?? "Unknown"}</small>
              </div>
              <div className="maneuver-badges">
                <span className="badge-confidence badge-estimated">Estimated</span>
                {sat.maneuver_detected ? (
                  <span className="maneuver-status-badge badge-warning">Possible maneuver</span>
                ) : (
                  <span className="maneuver-status-badge badge-normal">Normal orbit drift</span>
                )}
              </div>
            </div>

            <div className="maneuver-stats-grid">
              <div className="stat-box">
                <small>Semi-major axis (a)</small>
                <strong>{sat.latest_elements ? `${sat.latest_elements.a_km.toFixed(2)} km` : "—"}</strong>
              </div>
              <div className="stat-box">
                <small>Inclination (i)</small>
                <strong>{sat.latest_elements ? `${sat.latest_elements.inc_deg.toFixed(4)}°` : "—"}</strong>
              </div>
              <div className="stat-box">
                <small>Eccentricity (e)</small>
                <strong>{sat.latest_elements ? sat.latest_elements.ecc.toFixed(6) : "—"}</strong>
              </div>
              <div className="stat-box">
                <small>Snapshots tracked</small>
                <strong>{sat.snapshots_count}</strong>
              </div>
            </div>

            {sat.latest_delta && (
              <div className="maneuver-delta-details">
                <div className="delta-row">
                  <span>Last Δa (drift-corrected):</span>
                  <strong className={Math.abs(sat.latest_delta.delta_a_corrected_km) >= 1.0 ? "text-flagged" : ""}>
                    {sat.latest_delta.delta_a_corrected_km >= 0 ? "+" : ""}
                    {sat.latest_delta.delta_a_corrected_km.toFixed(3)} km
                  </strong>
                </div>
                <div className="delta-row">
                  <span>Last Δ inclination:</span>
                  <strong className={Math.abs(sat.latest_delta.delta_inc_deg) >= 0.01 ? "text-flagged" : ""}>
                    {sat.latest_delta.delta_inc_deg >= 0 ? "+" : ""}
                    {sat.latest_delta.delta_inc_deg.toFixed(4)}°
                  </strong>
                </div>
                <div className="delta-row">
                  <span>Span between snapshots:</span>
                  <span>{sat.latest_delta.dt_days.toFixed(1)} days</span>
                </div>
              </div>
            )}

            {sat.events.length > 0 && (
              <div className="maneuver-events-list">
                <small className="events-title">Flagged Discontinuity Events:</small>
                {sat.events.map((ev, eIdx) => (
                  <div key={eIdx} className="maneuver-event-row">
                    <span className="event-epoch">{ev.epoch_iso.slice(0, 10)}</span>
                    <span className="event-reason">{ev.reasons.join(" • ")}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="maneuver-card-explanation">
              <small>{sat.explanation}</small>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
