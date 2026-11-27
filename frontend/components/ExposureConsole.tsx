"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { analyzeDemoSite, askChhaya, checkChhayaBrief, getChhayaPositions, getReportedPattern } from "@/lib/api";
import type { ChhayaAskResponse, ChhayaBriefCheck, ChhayaExposure, ChhayaPositions, ChhayaWindow, ReportedPattern } from "@/lib/types";
import { countdown, DEMO_SITES, type DemoSite, utcLabel } from "@/lib/chhaya-demo";
import SimulationConsole from "@/components/SimulationConsole";

const ExposureGlobe = dynamic(() => import("@/components/ExposureGlobe"), {
  ssr: false,
  loading: () => <div className="orbit-loading">Loading globe…</div>,
});

type Risk = ChhayaWindow["risk"] | "QUIET";
const riskOrder: Record<Risk, number> = { HIGH: 5, MEDIUM: 4, EMISSION: 3, LOW: 2, QUIET: 1 };
const riskColor: Record<Risk, string> = { HIGH: "#d36b4f", MEDIUM: "#e8ad4a", EMISSION: "#b49bd2", LOW: "#79b8cc", QUIET: "#70b58b" };

function currentRisk(result: ChhayaExposure | null, ms: number): Risk {
  const active = result?.windows.filter((w) => ms >= Date.parse(w.start_utc) && ms <= Date.parse(w.end_utc)) ?? [];
  if (!active.length) return "QUIET";
  return active.reduce((best, item) => riskOrder[item.risk] > riskOrder[best] ? item.risk : best, "QUIET" as Risk);
}

function confidenceLabel(confidence: string) {
  return confidence === "Computed" ? "Computed" : confidence === "Estimated" ? "Estimated" : "Unverified";
}

function sensorNote(sensor: string, risk: string) {
  const description: Record<string, string> = {
    HIGH: "Modelled higher geometric access under the configured rules.",
    MEDIUM: "Modelled intermediate access under the configured rules.",
    LOW: "Modelled lower access under the configured rules.",
    EMISSION: "Modelled RF-related flag; interpretation depends on synthetic inputs.",
  };
  return `${sensor} · ${description[risk] ?? "Modelled pass window."}`;
}

function Timeline({ result, selectedMs, nowMs, onSelect, onSatellite }: {
  result: ChhayaExposure | null; selectedMs: number; nowMs: number;
  onSelect: (ms: number) => void; onSatellite: (name: string) => void;
}) {
  const start = result ? Date.parse(result.generated_utc) : nowMs;
  const end = start + (result?.hours ?? 72) * 3600000;
  const range = Math.max(end - start, 1);
  const position = (ms: number) => Math.min(100, Math.max(0, ((ms - start) / range) * 100));
  const quiet = result?.next_quiet_window;
  return <div className="timeline-wrap">
    <div className="timeline-axis"><span>{utcLabel(start)}</span><span>72-hour modeled horizon</span><span>{utcLabel(end)}</span></div>
    <div className="timeline-track" aria-label="72-hour modeled observation windows">
      {quiet && <div className="quiet-band" title={`Modeled quiet interval ${utcLabel(quiet.start_utc)} – ${utcLabel(quiet.end_utc)}`} style={{ left: `${position(Date.parse(quiet.start_utc))}%`, width: `${Math.max(0.4, position(Date.parse(quiet.end_utc)) - position(Date.parse(quiet.start_utc)))}%` }} />}
      {result?.windows.map((window, index) => {
        const left = position(Date.parse(window.start_utc));
        const right = position(Date.parse(window.end_utc));
        const uncertainty = Math.max(0.12, window.uncertainty_s / range * 100);
        return <button key={`${window.satellite}-${window.start_utc}-${index}`} className="window-bar"
          title={`${window.satellite} · ${window.sensor} · ${window.risk} · ${utcLabel(window.start_utc)}`}
          aria-label={`Select ${window.satellite} ${window.risk} window at ${utcLabel(window.start_utc)}`}
          style={{ left: `${left}%`, width: `${Math.max(0.45, right - left)}%`, backgroundColor: riskColor[window.risk] }}
          onClick={() => { onSelect(Date.parse(window.start_utc)); onSatellite(window.satellite); }}>
          <span style={{ left: `-${uncertainty}%`, width: `calc(100% + ${uncertainty * 2}%)` }} />
        </button>;
      })}
      <div className="timeline-now" style={{ left: `${position(nowMs)}%` }} title={`Now · ${utcLabel(nowMs)}`} />
      <button className="timeline-scrub" style={{ left: `${position(selectedMs)}%` }} title={`Selected time · ${utcLabel(selectedMs)}`} aria-label="Move globe to selected timeline time" onClick={() => onSelect(selectedMs)} />
      {!result && <span className="timeline-empty">Run a site analysis to load the timeline.</span>}
    </div>
    <div className="timeline-legend"><span><i style={{ background: "#70b58b" }} />Quiet window</span><span><i style={{ background: "#d36b4f" }} />High</span><span><i style={{ background: "#e8ad4a" }} />Medium</span><span><i className="uncertainty-key" />Uncertainty band</span></div>
  </div>;
}

export default function ExposureConsole() {
  const [site, setSite] = useState<DemoSite>(DEMO_SITES[0]);
  const [hours, setHours] = useState(72);
  const [emitting, setEmitting] = useState(false);
  const [result, setResult] = useState<ChhayaExposure | null>(null);
  const [positions, setPositions] = useState<ChhayaPositions | null>(null);
  const [brief, setBrief] = useState<ChhayaBriefCheck | null>(null);
  const [loading, setLoading] = useState(false);
  const [positionLoading, setPositionLoading] = useState(false);
  const [error, setError] = useState("");
  const [positionError, setPositionError] = useState("");
  const [briefError, setBriefError] = useState("");
  const [nowMs, setNowMs] = useState(Date.now());
  const [selectedMs, setSelectedMs] = useState(Date.now());
  const [selectedSatellite, setSelectedSatellite] = useState("");
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState<{ q: string; response: ChhayaAskResponse }[]>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState("");
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [analyticsTab, setAnalyticsTab] = useState<"impact" | "reported">("impact");
  const [reported, setReported] = useState<ReportedPattern | null>(null);
  const [reportedLoading, setReportedLoading] = useState(false);
  const [reportedError, setReportedError] = useState("");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const requestId = useRef(0);
  const askRequestId = useRef(0);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const load = useCallback(async (nextSite: DemoSite, nextHours: number, nextEmitting: boolean) => {
    const id = ++requestId.current;
    askRequestId.current += 1;
    setAskLoading(false); setAskError("");
    setLoading(true); setPositionLoading(true); setError(""); setPositionError(""); setBriefError("");
    setResult(null); setPositions(null); setBrief(null); setConversation([]); setSelectedSatellite("");
    try {
      const [exposure, orbitResult] = await Promise.allSettled([
        analyzeDemoSite(nextSite, nextHours, nextEmitting),
        getChhayaPositions(nextHours, 300),
      ]);
      if (id !== requestId.current) return;
      if (exposure.status === "fulfilled") {
        setResult(exposure.value);
        const generated = Date.parse(exposure.value.generated_utc);
        setSelectedMs(Number.isFinite(generated) ? generated : Date.now());
      } else setError(exposure.reason instanceof Error ? exposure.reason.message : "Site analysis failed.");
      setLoading(false);
      if (orbitResult.status === "fulfilled") setPositions(orbitResult.value);
      else setPositionError(orbitResult.reason instanceof Error ? orbitResult.reason.message : "Orbit positions are unavailable.");
      setPositionLoading(false);
      if (exposure.status === "fulfilled") {
        try {
          const checked = await checkChhayaBrief(exposure.value);
          if (id === requestId.current) setBrief(checked);
        } catch (cause) {
          if (id === requestId.current) setBriefError(cause instanceof Error ? cause.message : "Briefing is unavailable.");
        }
      }
    } catch (cause) {
      if (id === requestId.current) {
        setError(cause instanceof Error ? cause.message : "Unable to load demo data.");
        setLoading(false); setPositionLoading(false);
      }
    }
  }, []);

  useEffect(() => { void load(site, hours, emitting); return () => { requestId.current += 1; }; }, [load, site, hours, emitting]);

  const risk = useMemo(() => currentRisk(result, selectedMs), [result, selectedMs]);
  const nextHigh = result?.next_high_exposure_utc ?? null;
  const windowCount = result?.windows.length ?? 0;
  const ask = async (suggested?: string) => {
    const q = (suggested ?? question).trim();
    if (!q || !result) return;
    const id = ++askRequestId.current;
    const resultRequestId = requestId.current;
    setAskLoading(true); setAskError("");
    try {
      const response = await askChhaya(q, result);
      if (id !== askRequestId.current || resultRequestId !== requestId.current) return;
      setConversation((items) => [...items, { q, response }]);
      if (!suggested) setQuestion("");
    } catch (cause) {
      if (id === askRequestId.current && resultRequestId === requestId.current) {
        setAskError(cause instanceof Error ? cause.message : "The contextual answer is unavailable.");
      }
    } finally {
      if (id === askRequestId.current) setAskLoading(false);
    }
  };

  const openAnalytics = () => { setAnalyticsOpen(true); setAnalyticsTab("impact"); };
  const showReported = async () => {
    setAnalyticsOpen(true); setAnalyticsTab("reported");
    if (reported || reportedLoading) return;
    setReportedLoading(true); setReportedError("");
    try { setReported(await getReportedPattern()); }
    catch (cause) { setReportedError(cause instanceof Error ? cause.message : "Reported pattern is unavailable."); }
    finally { setReportedLoading(false); }
  };

  if (offline) return <div className="offline-shell"><div className="offline-head"><strong>CHHAYA · Offline synthetic scenarios</strong><button onClick={() => setOffline(false)}>Return to public-orbit demo</button></div><SimulationConsole /></div>;

  return <main className="exposure-app">
    <header className="exposure-topbar">
      <div className="brand-lockup"><div className="brand-mark">C</div><div><h1>CHHAYA</h1><span>PUBLIC ORBIT · DEMO ADVISORY</span></div></div>
      <div className="top-site"><small>SELECTED DEMO SITE</small><strong>{site.name}</strong><span>{site.note}</span></div>
      <div className="top-countdown"><small>NEXT MODELED QUIET WINDOW</small><strong>{countdown(result?.next_quiet_window?.start_utc, nowMs)}</strong><span>{result?.next_quiet_window ? utcLabel(result.next_quiet_window.start_utc) : "No interval returned"}</span></div>
      <div className="top-countdown"><small>NEXT HIGH EXPOSURE · MODELLED</small><strong>{countdown(nextHigh, nowMs)}</strong><span>{nextHigh ? utcLabel(nextHigh) : "No high window returned"}</span></div>
      <div className="score-block"><small>EXPOSURE SCORE</small><strong>{result ? `${result.exposure_score}` : "—"}<em>/100</em></strong><span>Calculated · simulated</span></div>
      <div className="top-actions"><span className={`data-badge ${loading || positionLoading ? "cached" : "live"}`}>{loading || positionLoading ? "LOADING" : "LIVE"}</span><button onClick={() => setOffline(true)}>Synthetic mode</button><button onClick={openAnalytics}>Analytics</button><button onClick={() => void showReported()}>Reported pattern</button><button aria-label="About and limitations" onClick={() => setAboutOpen(true)}>About</button></div>
    </header>
    <div className="demo-banner"><span>DEMO ONLY</span> Public orbit geometry is shown over fictional ocean coordinates. Modeled visibility cannot establish actual observation or tasking.</div>
    <section className="exposure-workspace">
      <aside className="site-panel">
        <div className="section-title"><div><small>SCENARIO INPUT</small><h2>Demo site</h2></div><span className="pill">FICTIONAL</span></div>
        <label className="control-label">Preset location<select value={site.id} onChange={(event) => setSite(DEMO_SITES.find((s) => s.id === event.target.value) ?? DEMO_SITES[0])}>{DEMO_SITES.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
        <div className="coord-row"><label className="control-label">Latitude<input readOnly value={`${site.lat.toFixed(4)}°`} /></label><label className="control-label">Longitude<input readOnly value={`${site.lon.toFixed(4)}°`} /></label></div>
        <label className="control-label">Forecast horizon<select value={hours} onChange={(event) => setHours(Number(event.target.value))}><option value={24}>24 hours</option><option value={48}>48 hours</option><option value={72}>72 hours</option></select></label>
        <label className="toggle-row"><span><strong>RF-emitting demo input</strong><small>Controls the model flag only</small></span><input type="checkbox" checked={emitting} onChange={(event) => setEmitting(event.target.checked)} /></label>
        <div className="site-coordinates"><small>FIXED DUMMY COORDINATES</small><p>{site.note}</p><span>{site.lat.toFixed(3)}, {site.lon.toFixed(3)}</span></div>
        <button className="primary-button" disabled={loading} onClick={() => void load(site, hours, emitting)}>{loading ? "Updating analysis…" : "Refresh analysis"}</button>
        <p className="panel-disclaimer">Advisory demo. This fictional scenario does not describe a real location, observed activity, or operational recommendation.</p>
      </aside>
      <section className="globe-panel"><div className="globe-heading"><div><small>PUBLIC CATALOG ORBITS</small><h2>Geometric visibility view</h2></div><div className="risk-indicator"><i style={{ background: riskColor[risk] }} />{risk === "QUIET" ? "No modeled window at selected time" : `Modelled ${risk.toLowerCase()} window`}</div></div>
        <div className="globe-stage"><ExposureGlobe site={site} positions={positions} selectedTimeMs={selectedMs} risk={risk} selectedSatellite={selectedSatellite} onSelectSatellite={setSelectedSatellite} />{positionLoading && <div className="map-toast">Loading public orbit tracks…</div>}{positionError && <div className="map-toast map-error" role="alert">Orbit tracks unavailable: {positionError}</div>}{selectedSatellite && <div className="selected-sat">Selected track · {selectedSatellite}</div>}</div>
        <div className="globe-foot"><span><i className="site-dot" />Selected site · {site.name}</span><span>Track timestamps follow source samples; scrub time to inspect a position.</span></div>
      </section>
      <aside className="advisory-side">
        <section className="right-section"><div className="section-title"><div><small>72-HOUR OUTLOOK</small><h2>Modeled windows</h2></div><span className="count-pill">{windowCount}</span></div>
          {loading && <p className="inline-state">Calculating using configured public inputs…</p>}
          {error && <div className="inline-error" role="alert"><strong>Analysis unavailable</strong><p>{error}</p><button onClick={() => void load(site, hours, emitting)}>Retry</button><button onClick={() => setOffline(true)}>Open synthetic mode</button></div>}
          {!loading && !error && result?.windows.length === 0 && <p className="inline-state">No modeled windows were returned for this horizon. Check skipped sources and freshness below.</p>}
          <div className="window-list">{result?.windows.slice(0, 12).map((window) => <button className={`window-card ${selectedSatellite === window.satellite ? "selected" : ""}`} key={`${window.satellite}-${window.start_utc}`} onClick={() => { setSelectedMs(Date.parse(window.start_utc)); setSelectedSatellite(window.satellite); }}>
            <span className="window-card-top"><i style={{ background: riskColor[window.risk] }} />{window.sensor}<b>{window.risk}</b></span><strong>{window.satellite}</strong><span>{utcLabel(window.start_utc)}</span><div className="badges"><em>{confidenceLabel(window.pass_confidence)}</em><em>{confidenceLabel(window.spec_confidence)}</em></div><small>{sensorNote(window.sensor, window.risk)}</small>
          </button>)}</div>
          {(result?.windows.length ?? 0) > 12 && <p className="muted-copy">Showing first 12 of {result?.windows.length} returned windows. Timeline includes all.</p>}
        </section>
        <section className="right-section freshness-section"><div className="section-title"><div><small>INPUT STATUS</small><h2>Freshness & provenance</h2></div></div>
          {positionLoading && <p className="inline-state">Fetching orbit source metadata…</p>}
          {result?.freshness.tles.map((tle) => <div className="freshness-row" key={tle.satellite}><span>{tle.satellite}</span><b>{Number.isFinite(tle.tle_age_days) ? `${tle.tle_age_days.toFixed(1)} d` : "Unknown age"}</b><small>{tle.source}</small></div>)}
          <div className="freshness-row"><span>Cloud input</span><b>{result?.freshness.cloud_source ?? "Not available"}</b><small>Used only where applicable in model rules</small></div>
          {result?.skipped.map((item) => <p className="skipped-note" key={item}>Skipped source: {item}</p>)}
          <p className="confidence-note">Computed / Estimated / Unverified describe source or method status; they are not statistically validated confidence.</p>
        </section>
        <section className="right-section briefing-section"><div className="section-title"><div><small>GROUNDED TO SELECTED RESULT</small><h2>Simulation briefing</h2></div><span className="grounded-badge">{brief?.grounded ? "GROUNDED" : "—"}</span></div>
          {briefError && <p className="inline-error" role="alert">Briefing unavailable: {briefError}</p>}
          {!brief && !briefError && <p className="inline-state">{loading ? "Waiting for analysis…" : "Loading result-grounded briefing…"}</p>}
          {brief && <><p className="brief-copy">{brief.brief}</p><p className="template-note">Grounded · deterministic rule-based template. This endpoint is not generating Groq text.</p><button className="text-button" disabled={loading} onClick={() => void load(site, hours, emitting)}>Regenerate briefing</button></>}
          <h3>Ask about this result <span className="engine-badge">ENGINE</span></h3><div className="ask-suggestions">{["Next quiet window", "How many passes", "Am I exposed at 05:00 IST?"].map((suggestion) => <button key={suggestion} disabled={!result || askLoading} onClick={() => void ask(suggestion)}>{suggestion}</button>)}</div><form className="question-form" onSubmit={(event) => { event.preventDefault(); void ask(); }}><input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about this selected analysis…" aria-label="Ask a question about this simulation" disabled={!result || askLoading} /><button disabled={!result || !question.trim() || askLoading}>{askLoading ? "…" : "Ask"}</button></form>
          {askError && <p className="inline-error" role="alert">Answer unavailable: {askError} <button onClick={() => void ask()}>Retry</button></p>}
          <div className="conversation" aria-live="polite">{conversation.map((item, index) => <article key={`${index}-${item.q}`}><strong>You · {item.q}</strong><p>{item.response.answer}</p><div className="answer-meta"><span>Intent: {item.response.intent}</span><span className="engine-badge">{item.response.source ?? "ENGINE"}</span></div><small>{item.response.disclaimer}</small></article>)}</div>
        </section>
      </aside>
    </section>
    <footer className="timeline-panel"><div className="timeline-heading"><div><small>SELECT A BAR TO INSPECT ITS TRACK TIME</small><h2>Orbit and exposure timeline</h2></div><span>{utcLabel(selectedMs)}</span></div><Timeline result={result} selectedMs={selectedMs} nowMs={nowMs} onSelect={setSelectedMs} onSatellite={setSelectedSatellite} /></footer>
    {analyticsOpen && <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setAnalyticsOpen(false); }}><aside className="analytics-drawer" aria-label="Demo analytics"><div className="drawer-heading"><div><small>SELECTED SITE ANALYSIS</small><h2>Analytics</h2></div><button onClick={() => setAnalyticsOpen(false)} aria-label="Close analytics">×</button></div><div className="drawer-tabs" role="tablist"><button role="tab" aria-selected={analyticsTab === "impact"} onClick={() => setAnalyticsTab("impact")}>Impact</button><button role="tab" aria-selected={analyticsTab === "reported"} onClick={() => { setAnalyticsTab("reported"); void showReported(); }}>Reported pattern</button></div>{analyticsTab === "impact" ? <><div className="drawer-metrics"><article><small>Exposure score</small><strong>{result?.exposure_score ?? "—"}<em>/100</em></strong></article><article><small>Modeled windows</small><strong>{result?.windows.length ?? "—"}</strong></article><article><small>Selected time class</small><strong>{risk}</strong></article><article><small>Horizon</small><strong>{result ? `${result.hours} h` : "—"}</strong></article></div><h3>Engine impact summary</h3>{result?.impact ? <><div className="impact-grid">{([["Hours analysed", result.impact.hours_analysed], ["Optical passes", result.impact.optical_passes], ["Optical usable under forecast cloud", result.impact.optical_usable_under_forecast_cloud], ["Optical limited by night or cloud", result.impact.optical_limited_by_night_or_cloud], ["SAR passes", result.impact.sar_passes], ["RF-sensing passes", result.impact.rf_sensing_passes], ["Quiet-window hours", result.impact.quiet_window_hours], ["Exposure score", result.impact.exposure_score]] as const).map(([label, value]) => <article key={label}><small>{label}</small><strong>{value}</strong></article>)}</div><p className="impact-caption">{result.impact.note}</p></> : <p className="inline-state">{result ? "Impact metrics are not included in this backend response." : "Run a site analysis to load impact metrics."}</p>}<p className="panel-disclaimer">Impact values are supplied by the backend; no duplicate impact counts are calculated in the frontend.</p></> : <section className="reported-content"><h3>{reported?.title ?? "Reported pattern"}</h3>{reported?.note && <p className="reported-note">{reported.note}</p>}{reportedLoading && <p className="inline-state">Loading reported sources…</p>}{reportedError && <p className="inline-error" role="alert">Could not load: {reportedError} <button onClick={() => { setReported(null); void showReported(); }}>Retry</button></p>}{reported && reported.items.map((item) => <article className="reported-item" key={item.id}><span className="reported-badge">Reported, not recomputed</span><p>{item.claim}</p>{item.catalog_match.length > 0 && <div className="reported-matches">{item.catalog_match.map((satellite) => <button key={satellite} onClick={() => { setSelectedSatellite(satellite); const match = result?.windows.find((window) => window.satellite === satellite); if (match) setSelectedMs(Date.parse(match.start_utc)); setAnalyticsOpen(false); }}>{`Show ${satellite} track`}</button>)}</div>}<div className="reported-sources">{item.sources.filter((source) => { try { return new URL(source.url).protocol === "https:"; } catch { return false; } }).map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.name} ↗</a>)}</div></article>)}</section>}</aside></div>}
    {aboutOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAboutOpen(false); }}><section className="about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title"><div className="drawer-heading"><div><small>CHHAYA · DEMO SCOPE</small><h2 id="about-title">About and limitations</h2></div><button onClick={() => setAboutOpen(false)} aria-label="Close about">×</button></div><p><strong>What can be modeled:</strong> geometric access windows for the public catalog entries and fixed fictional ocean coordinates, subject to source data and the backend configured rules.</p><p><strong>What this does not establish:</strong> whether a satellite observed, imaged, collected from, or was tasked over a location. Orbit positions are not sensor tasking or confirmed observations.</p><p><strong>Sources:</strong> Orbit elements and source/freshness labels are supplied by the backend catalog and its configured public TLE providers. Cloud-source status is supplied by the backend. Values can be stale, unavailable, or skipped; see each result provenance.</p><p><strong>Positioning:</strong> CHHAYA is a synthetic/demo interpretation interface. Its outputs are model calculations and advisory explanations only; they are not real-world intelligence, validated forecasts, or operational recommendations.</p><p><strong>Uncertainty:</strong> Badges indicate computed, estimated, or unverified inputs/methods. They are not statistical confidence intervals. Simplifying assumptions and missing sources can change results.</p><button className="primary-button" onClick={() => setAboutOpen(false)}>Understood</button></section></div>}
  </main>;
}
