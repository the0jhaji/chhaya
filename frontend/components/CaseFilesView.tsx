"use client";

import { useEffect, useState } from "react";
import { getCaseFiles } from "@/lib/api";
import type { CaseFileEntry } from "@/lib/types";

export default function CaseFilesView() {
  const [entries, setEntries] = useState<CaseFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      try {
        const data = await getCaseFiles(ctrl.signal);
        if (active) setEntries(data);
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Failed to load case files");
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
    return <div className="case-files-loading">Loading historical case files...</div>;
  }

  if (error) {
    return <div className="case-files-error">Error loading case files: {error}</div>;
  }

  return (
    <div className="case-files-container">
      <div className="case-files-header">
        <div>
          <h3>Historical Observation Case Files</h3>
          <p>
            Documented historical cases analyzing satellite observation claims over Indian subcontinent sites.
            All claims are indexed with public citations and evidentiary confidence ratings.
          </p>
        </div>
      </div>

      {/* Horizontal Three-Card Timeline */}
      <div className="case-timeline-horizontal">
        {entries.map((entry) => (
          <article key={entry.year} className={`case-card ${entry.year === 1998 ? "documented-card" : ""}`}>
            <div className="case-card-header">
              <span className="case-year-pill">{entry.year}</span>
              {entry.year === 1998 && (
                <span className="case-badge-documented" title="Historical records documented from archives, not simulated">
                  Documented, not recomputed
                </span>
              )}
            </div>
            <h4>{entry.title}</h4>
            <p className="case-summary">{entry.summary}</p>

            <div className="case-items-list">
              <h5>Claims & Observations</h5>
              {entry.items.map((item, idx) => (
                <div key={idx} className="case-item">
                  <div className="case-item-top">
                    <span className={`status-badge status-${item.status.toLowerCase()}`}>
                      {item.status}
                    </span>
                  </div>
                  <p className="case-claim">{item.claim}</p>
                  <div className="case-sources">
                    <small>Sources: </small>
                    {item.sources.map((src, sIdx) => (
                      <a
                        key={sIdx}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="case-source-link"
                      >
                        {src.name}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>

      {/* Then vs Now Comparison Table */}
      <div className="then-now-section">
        <div className="then-now-header">
          <h4>Then vs. Now: Subcontinent Satellite Observation Evolution</h4>
          <p>Key technical shifts between the 1998 Pokhran-II era and the 2025 multi-sensor constellation environment.</p>
        </div>
        <div className="table-responsive">
          <table className="then-now-table">
            <thead>
              <tr>
                <th>Capability / Dimension</th>
                <th>1998 (Pokhran-II Era)</th>
                <th>2025 (Modern Constellation Era)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Constellation Scale</strong></td>
                <td>Isolated sovereign reconnaissance satellites (KH-11, KH-12, Lacrosse)</td>
                <td>Proliferated commercial and sovereign mega-constellations (ESA, Gaofen, Yaogan, Capella)</td>
              </tr>
              <tr>
                <td><strong>Revisit Cadence</strong></td>
                <td>6 to 24 hour predictable orbital blind spots</td>
                <td>Sub-daily to hourly multi-sensor coverage across subcontinent sites</td>
              </tr>
              <tr>
                <td><strong>Sensor Modalities</strong></td>
                <td>Primarily daylight electro-optical with limited SAR capability</td>
                <td>All-weather Synthetic Aperture Radar (SAR), steerable optical, and RF/SIGINT triangulation</td>
              </tr>
              <tr>
                <td><strong>Weather Constraints</strong></td>
                <td>Heavy monsoon cloud cover and sandstorms blocked optical sensors</td>
                <td>SAR operates independently of solar light, cloud cover, and dust storms</td>
              </tr>
              <tr>
                <td><strong>Orbit Dynamics</strong></td>
                <td>Static Keplerian orbits predictable via standard ephemeris</td>
                <td>Rapid retasking, electric propulsion orbital station-keeping, and off-nadir steering</td>
              </tr>
              <tr>
                <td><strong>Operational Approach</strong></td>
                <td>Tactical evasion attempted during predictable blind windows</td>
                <td>Transparent exposure awareness; acknowledgement that modern constellations maintain persistent access</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
