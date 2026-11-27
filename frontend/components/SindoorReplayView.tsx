"use client";

import { useEffect, useState } from "react";
import { replaySindoor } from "@/lib/api";
import type { SindoorReplayResponse } from "@/lib/types";

export default function SindoorReplayView() {
  const [data, setData] = useState<SindoorReplayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      try {
        const res = await replaySindoor("2025-05-06T00:00:00Z", ctrl.signal);
        if (active) setData(res);
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Failed to load Sindoor replay");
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
    return <div className="replay-loading">Recomputing Sindoor historical replay...</div>;
  }

  if (error) {
    return <div className="replay-error">Error loading replay: {error}</div>;
  }

  return (
    <div className="sindoor-replay-container">
      <div className="replay-header">
        <div>
          <h3>Sindoor Historical Replay (May 2025)</h3>
          <p>
            Recomputed from archived TLE snapshots at civilian preset site{" "}
            <strong>{data?.site.name ?? "Jamnagar"} ({data?.site.lat.toFixed(4)}°N, {data?.site.lon.toFixed(4)}°E)</strong>.
            Evaluates modeled observation passes before vs after the <strong>7 May 2025 00:00 UTC</strong> boundary.
          </p>
        </div>
        <div className="replay-boundary-badge">
          <span>Boundary: 2025-05-07 00:00 UTC</span>
        </div>
      </div>

      <div className="replay-summary-card">
        <div className="summary-status-row">
          <span className="summary-title">Operational Cadence Shift Analysis:</span>
          {data?.change_detected ? (
            <span className="badge-warning">Operational change detected</span>
          ) : (
            <span className="badge-normal">No significant change detected</span>
          )}
        </div>
        <p className="summary-note-text">{data?.summary_note}</p>
      </div>

      <div className="table-responsive">
        <table className="sindoor-comparison-table">
          <thead>
            <tr>
              <th>Satellite</th>
              <th>Sensor</th>
              <th>Effective Passes (Before May 7)</th>
              <th>Effective Passes (After May 7)</th>
              <th>Mean Duration (Before)</th>
              <th>Mean Duration (After)</th>
              <th>Cadence Status</th>
            </tr>
          </thead>
          <tbody>
            {data?.satellites.map((sat) => (
              <tr key={sat.norad_id}>
                <td><strong>{sat.satellite}</strong></td>
                <td><span className="sensor-tag">{sat.sensor}</span></td>
                <td>{sat.effective_windows_before_may7}</td>
                <td>{sat.effective_windows_after_may7}</td>
                <td>{sat.mean_duration_before_s > 0 ? `${sat.mean_duration_before_s.toFixed(0)}s` : "—"}</td>
                <td>{sat.mean_duration_after_s > 0 ? `${sat.mean_duration_after_s.toFixed(0)}s` : "—"}</td>
                <td>
                  {sat.change_detected ? (
                    <span className="status-badge status-warning">Shift</span>
                  ) : (
                    <span className="status-badge status-reported">Steady</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data?.impact && (
        <div className="replay-impact-grid">
          <div className="impact-box">
            <small>Hours Analyzed</small>
            <strong>{data.impact.hours_analysed}h</strong>
          </div>
          <div className="impact-box">
            <small>Optical Passes</small>
            <strong>{data.impact.optical_passes}</strong>
          </div>
          <div className="impact-box">
            <small>SAR Passes (All-Weather)</small>
            <strong>{data.impact.sar_passes}</strong>
          </div>
          <div className="impact-box">
            <small>Exposure Score</small>
            <strong>{data.impact.exposure_score}/100</strong>
          </div>
        </div>
      )}
    </div>
  );
}
