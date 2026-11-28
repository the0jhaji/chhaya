"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { analyzeDemoSite, askChhaya, checkChhayaBrief, generateChhayaBrief, getChhayaPositions, getReportedPattern, simulateWhatIf } from "@/lib/api";
import type { ChhayaAskResponse, ChhayaBriefCheck, ChhayaBriefResponse, ChhayaExposure, ChhayaPositions, ChhayaWindow, ReportedPattern, WhatIfResult } from "@/lib/types";
import {
  countdown,
  DEMO_SITES,
  type DemoSite,
  formatTimeLabel,
  formatTimeShort,
  formatTimeBare,
  type TimezoneMode,
} from "@/lib/chhaya-demo";
import SimulationConsole from "@/components/SimulationConsole";
import RoutePlannerPanel from "@/components/RoutePlannerPanel";
import ExposureClock from "@/components/ExposureClock";
import WhatIfPanel from "@/components/WhatIfPanel";
import ActivityDrawer from "@/components/ActivityDrawer";
import WhyRatingPanel from "@/components/WhyRatingPanel";
import CaseFilesView from "@/components/CaseFilesView";
import ManeuverWatchView from "@/components/ManeuverWatchView";
import SindoorReplayView from "@/components/SindoorReplayView";
import type { UserActivity } from "@/lib/types";
import { PRESET_ROUTES } from "@/lib/chhaya-demo";
import type { RouteResponse, RouteSamplePoint, RouteWaypoint } from "@/lib/types";

const ExposureGlobe = dynamic(() => import("@/components/ExposureGlobe"), {
  ssr: false,
  loading: () => <div className="orbit-loading"><div className="skeleton-pulse">Initializing real-time globe…</div></div>,
});

type Risk = ChhayaWindow["risk"] | "QUIET";
const riskOrder: Record<Risk, number> = { HIGH: 5, MEDIUM: 4, EMISSION: 3, LOW: 2, QUIET: 1 };
const riskColor: Record<Risk, string> = {
  HIGH: "#d36b4f",
  MEDIUM: "#e8ad4a",
  EMISSION: "#b49bd2",
  LOW: "#79b8cc",
  QUIET: "#70b58b",
};

function currentRisk(result: ChhayaExposure | null, ms: number): Risk {
  const active = result?.windows.filter((w) => ms >= Date.parse(w.start_utc) && ms <= Date.parse(w.end_utc)) ?? [];
  if (!active.length) return "QUIET";
  return active.reduce((best, item) => riskOrder[item.risk] > riskOrder[best] ? item.risk : best, "QUIET" as Risk);
}

function isEffectiveWindow(window: ChhayaWindow, emitting: boolean): boolean {
  if (window.sensor === "RF" && !emitting) return false;
  return window.risk === "HIGH" || window.risk === "MEDIUM" || (window.risk === "EMISSION" && emitting);
}

function confidenceLabel(confidence: string) {
  return confidence === "Computed" ? "Computed" : confidence === "Estimated" ? "Estimated" : "Unverified";
}

function sensorNote(sensor: string, risk: string) {
  const description: Record<string, string> = {
    HIGH: "High modelled geometric access under public rules.",
    MEDIUM: "Intermediate access window under public rules.",
    LOW: "Low modelled access (night or overcast conditions).",
    EMISSION: "Modelled RF detection pass window; consider emission controls.",
  };
  return `${sensor} · ${description[risk] ?? "Modelled pass window."}`;
}

function timeAgo(ms: number | null, now: number): string {
  if (!ms) return "Pending analysis";
  const diffS = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffS < 60) return `Updated ${diffS}s ago`;
  const diffM = Math.floor(diffS / 60);
  return `Updated ${diffM}m ago`;
}

function Timeline({
  result,
  selectedMs,
  nowMs,
  timezone,
  selectedSatellite,
  onSelect,
  onSatellite,
  onSelectWindow,
  whatIfResult,
  onResetWhatIf,
}: {
  result: ChhayaExposure | null;
  selectedMs: number;
  nowMs: number;
  timezone: TimezoneMode;
  selectedSatellite?: string;
  onSelect: (ms: number) => void;
  onSatellite: (name: string) => void;
  onSelectWindow?: (win: ChhayaWindow) => void;
  whatIfResult?: WhatIfResult | null;
  onResetWhatIf?: () => void;
}) {
  const start = result ? Date.parse(result.generated_utc) : nowMs;
  const end = start + (result?.hours ?? 72) * 3600000;
  const range = Math.max(end - start, 1);
  const position = (ms: number) => Math.min(100, Math.max(0, ((ms - start) / range) * 100));
  const quiet = result?.next_quiet_window;

  const displayWindows = useMemo(() => {
    if (!whatIfResult || !result) return (result?.windows ?? []).map((w: ChhayaWindow) => ({ ...w, isOutline: false }));
    const targetSat = whatIfResult.scenario.satellite;
    const items: (ChhayaWindow & { isOutline?: boolean })[] = [];

    // Baseline windows of target satellite as outlines
    const baseTargetWins = whatIfResult.baseline.windows.filter((w) => w.satellite === targetSat);
    for (const bw of baseTargetWins) {
      items.push({ ...bw, isOutline: true });
    }
    // Scenario windows of target satellite as filled
    const scenTargetWins = whatIfResult.scenario.target_windows || [];
    for (const sw of scenTargetWins) {
      items.push({ ...sw, isOutline: false });
    }
    // Unaffected satellites from current result
    const otherWins = result.windows.filter((w) => w.satellite !== targetSat);
    for (const ow of otherWins) {
      items.push({ ...ow, isOutline: false });
    }
    return items;
  }, [result, whatIfResult]);

  return (
    <div className="timeline-wrap">
      {whatIfResult && (
        <div className="whatif-timeline-banner">
          <span className="hypothetical-badge">Hypothetical</span>
          <span className="whatif-banner-metric">
            Score: <strong>{whatIfResult.baseline.exposure_score.toFixed(3)} → {whatIfResult.scenario.exposure_score.toFixed(3)} ({whatIfResult.diff.score_delta > 0 ? `+${whatIfResult.diff.score_delta.toFixed(3)}` : whatIfResult.diff.score_delta.toFixed(3)})</strong>
          </span>
          <span className="whatif-banner-metric">
            Quiet: <strong>{whatIfResult.baseline.quiet_hours}h → {whatIfResult.scenario.quiet_hours}h ({whatIfResult.diff.quiet_hours_delta > 0 ? `+${whatIfResult.diff.quiet_hours_delta}` : whatIfResult.diff.quiet_hours_delta}h)</strong>
          </span>
          {onResetWhatIf && (
            <button type="button" className="whatif-reset-pill" onClick={onResetWhatIf}>
              ↺ Reset
            </button>
          )}
        </div>
      )}
      <div className="timeline-axis">
        <span>{formatTimeLabel(start, timezone)}</span>
        <span>{result ? `${result.hours}-hour modeled horizon` : "72-hour modeled horizon"}</span>
        <span>{formatTimeLabel(end, timezone)}</span>
      </div>
      <div className="timeline-track" aria-label="Modeled observation windows timeline">
        {quiet && (
          <div
            className="quiet-band"
            title={`Modeled quiet interval ${formatTimeLabel(quiet.start_utc, timezone)} – ${formatTimeLabel(quiet.end_utc, timezone)}`}
            style={{
              left: `${position(Date.parse(quiet.start_utc))}%`,
              width: `${Math.max(0.4, position(Date.parse(quiet.end_utc)) - position(Date.parse(quiet.start_utc)))}%`,
            }}
          />
        )}
        {displayWindows.map((window, index) => {
          const left = position(Date.parse(window.start_utc));
          const right = position(Date.parse(window.end_utc));
          const uncertainty = Math.max(0.12, (window.uncertainty_s / range) * 100);
          const isActive = nowMs >= Date.parse(window.start_utc) && nowMs <= Date.parse(window.end_utc);
          const isSelected = selectedSatellite === window.satellite;
          const isOutline = Boolean(window.isOutline);
          // Ensure optical passes are not too thin; minimum 1.4% width for optical, 0.9% for others
          const minWidthPct = window.sensor === "OPTICAL" ? 1.4 : 0.9;
          const barWidth = Math.max(minWidthPct, right - left);

          return (
            <button
              key={`${window.satellite}-${window.start_utc}-${index}-${isOutline ? "outline" : "filled"}`}
              className={`window-bar ${isActive ? "active-window" : ""} ${isSelected ? "selected-window" : ""} ${isOutline ? "window-bar-outline" : "window-bar-filled"}`}
              title={`${window.satellite} (${window.sensor}) ${isOutline ? "[Baseline outline]" : "[What-If/Active]"} · ${window.risk} · ${formatTimeLabel(window.start_utc, timezone)}`}
              aria-label={`Select ${window.satellite} ${window.risk} window at ${formatTimeLabel(window.start_utc, timezone)}`}
              style={{
                left: `${left}%`,
                width: `${barWidth}%`,
                backgroundColor: isOutline ? "transparent" : riskColor[window.risk],
                border: isOutline ? `2px dashed ${riskColor[window.risk]}` : undefined,
                boxShadow: isOutline ? `inset 0 0 4px ${riskColor[window.risk]}` : undefined,
                zIndex: isOutline ? 2 : 3,
              }}
              onClick={() => {
                onSelect(Date.parse(window.start_utc));
                onSatellite(window.satellite);
                onSelectWindow?.(window);
              }}
            >
              <span style={{ left: `-${uncertainty}%`, width: `calc(100% + ${uncertainty * 2}%)` }} />
            </button>
          );
        })}
        {/* Moving "Now" marker */}
        <div
          className="timeline-now"
          style={{ left: `${position(nowMs)}%` }}
          title={`Now · ${formatTimeLabel(nowMs, timezone)}`}
        >
          <span className="now-pin" />
        </div>
        <button
          className="timeline-scrub"
          style={{ left: `${position(selectedMs)}%` }}
          title={`Selected time · ${formatTimeLabel(selectedMs, timezone)}`}
          aria-label="Move globe to selected timeline time"
          onClick={() => onSelect(selectedMs)}
        />
        {!result && <span className="timeline-empty">Run a site analysis to load the timeline.</span>}
      </div>
      <div className="timeline-legend">
        <span><i style={{ background: "#70b58b" }} />Quiet window</span>
        {whatIfResult && (
          <>
            <span><i style={{ background: "transparent", border: "2px dashed #e8ad4a" }} />Baseline (outline)</span>
            <span><i style={{ background: "#e8ad4a" }} />Scenario (filled)</span>
          </>
        )}
        <span><i style={{ background: "#d36b4f" }} />High exposure</span>
        <span><i style={{ background: "#e8ad4a" }} />Medium exposure</span>
        <span><i style={{ background: "#b49bd2" }} />RF sensing</span>
        <span><i style={{ background: "#79b8cc" }} />Low exposure</span>
      </div>
    </div>
  );
}

export default function ExposureConsole() {
  const headerRef = useRef<HTMLElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [site, setSite] = useState<DemoSite>(DEMO_SITES[0]);
  const [inputLat, setInputLat] = useState(DEMO_SITES[0].lat.toFixed(4));
  const [inputLon, setInputLon] = useState(DEMO_SITES[0].lon.toFixed(4));
  const [coordError, setCoordError] = useState("");
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState("");

  const [hours, setHours] = useState(72);
  const [emitting, setEmitting] = useState(false);
  const [timezone, setTimezone] = useState<TimezoneMode>("IST");

  const [result, setResult] = useState<ChhayaExposure | null>(null);
  const [positions, setPositions] = useState<ChhayaPositions | null>(null);
  const [brief, setBrief] = useState<ChhayaBriefCheck | null>(null);
  const [loading, setLoading] = useState(false);
  const [positionLoading, setPositionLoading] = useState(false);

  const [error, setError] = useState("");
  const [positionError, setPositionError] = useState("");
  const [briefError, setBriefError] = useState("");
  const [llmBrief, setLlmBrief] = useState<ChhayaBriefResponse | null>(null);
  const [llmBriefLoading, setLlmBriefLoading] = useState(false);
  const [llmBriefError, setLlmBriefError] = useState("");

  const [nowMs, setNowMs] = useState(0);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number | null>(null);
  const [selectedMs, setSelectedMs] = useState(0);
  const [selectedSatellite, setSelectedSatellite] = useState("");

  const next3Sats = useMemo(() => {
    if (!result?.windows) return [];
    const upcoming = result.windows
      .filter((w) => new Date(w.end_utc).getTime() > selectedMs)
      .slice(0, 3)
      .map((w) => w.satellite);
    return Array.from(new Set(upcoming));
  }, [result?.windows, selectedMs]);

  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState<{ q: string; response: ChhayaAskResponse }[]>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState("");

  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [customEpochInput, setCustomEpochInput] = useState("");
  const [railCollapsed, setRailCollapsed] = useState(false);

  // What-If hypothetical simulation state
  const AVAILABLE_WHATIF_SATELLITES = useMemo(() => [
    { name: "Sentinel-1A", sensor: "SAR", defaultReach: 400, minReach: 160, maxReach: 800 },
    { name: "Sentinel-2A", sensor: "OPTICAL", defaultReach: 145, minReach: 58, maxReach: 290 },
    { name: "Gaofen-11 (from public reporting)", sensor: "OPTICAL", defaultReach: 250, minReach: 100, maxReach: 400 },
    { name: "Yaogan-30 (from public reporting)", sensor: "RF", defaultReach: 250, minReach: 100, maxReach: 400 },
  ], []);

  const [whatIfActive, setWhatIfActive] = useState(false);
  const [whatIfSat, setWhatIfSat] = useState<string>("Sentinel-1A");
  const [whatIfDeltaA, setWhatIfDeltaA] = useState<number>(0);
  const [whatIfReach, setWhatIfReach] = useState<number>(400);
  const [whatIfLoading, setWhatIfLoading] = useState(false);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfResult | null>(null);
  const [whatIfError, setWhatIfError] = useState<string | null>(null);
  const whatIfAbortRef = useRef<AbortController | null>(null);

  const handleSelectWhatIfSat = (satName: string) => {
    setWhatIfSat(satName);
    const found = AVAILABLE_WHATIF_SATELLITES.find((s) => s.name === satName);
    if (found) {
      setWhatIfReach(found.defaultReach);
    }
  };

  const handleResetWhatIf = () => {
    setWhatIfDeltaA(0);
    const found = AVAILABLE_WHATIF_SATELLITES.find((s) => s.name === whatIfSat);
    if (found) {
      setWhatIfReach(found.defaultReach);
    }
  };

  // Debounce 300 ms and cancel in-flight requests
  useEffect(() => {
    if (!whatIfActive) {
      if (whatIfAbortRef.current) {
        whatIfAbortRef.current.abort();
        whatIfAbortRef.current = null;
      }
      setWhatIfResult(null);
      setWhatIfLoading(false);
      setWhatIfError(null);
      return;
    }

    if (whatIfAbortRef.current) {
      whatIfAbortRef.current.abort();
    }
    const controller = new AbortController();
    whatIfAbortRef.current = controller;

    setWhatIfLoading(true);
    setWhatIfError(null);

    const timer = setTimeout(async () => {
      try {
        const data = await simulateWhatIf(
          {
            lat: site.lat,
            lon: site.lon,
            hours,
            emitting,
            satellite: whatIfSat,
            delta_a_km: whatIfDeltaA,
            reach_km: whatIfReach,
            maneuver_at_hours: 0,
          },
          controller.signal
        );
        setWhatIfResult(data);
        setWhatIfLoading(false);
      } catch (err: unknown) {
        if ((err as Error).name !== "AbortError") {
          setWhatIfError((err as Error).message || "Failed to compute what-if scenario");
          setWhatIfLoading(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [whatIfActive, whatIfSat, whatIfDeltaA, whatIfReach, site.lat, site.lon, hours, emitting]);
  const [analyticsTab, setAnalyticsTab] = useState<
    "impact" | "reported" | "route" | "case-files" | "maneuvers" | "sindoor-replay"
  >("impact");
  const [routeWaypoints, setRouteWaypoints] = useState<RouteWaypoint[]>(PRESET_ROUTES[0].waypoints);
  const [routeActivePoints, setRouteActivePoints] = useState<RouteSamplePoint[] | null>(null);
  const [selectedRouteDeparture, setSelectedRouteDeparture] = useState<string | null>(null);
  const [routeActiveTimeMs, setRouteActiveTimeMs] = useState<number | null>(null);

  // Bottom dock tabs & Exposure Clock
  const [dockTab, setDockTab] = useState<"timeline" | "clock">("timeline");
  const [activityDrawerOpen, setActivityDrawerOpen] = useState(false);
  const [whyPanelOpen, setWhyPanelOpen] = useState(false);
  const [selectedWindowForWhy, setSelectedWindowForWhy] = useState<ChhayaWindow | null>(null);

  // User activities stored strictly in sessionStorage
  const [activities, setActivities] = useState<UserActivity[]>([]);

  const handleSaveActivities = useCallback((newActs: UserActivity[]) => {
    setActivities(newActs);
    try {
      sessionStorage.setItem("chhaya_user_activities", JSON.stringify(newActs));
    } catch {}
  }, []);

  const closeAllDrawers = useCallback(() => {
    setAnalyticsOpen(false);
    setWhyPanelOpen(false);
    setActivityDrawerOpen(false);
    setAboutOpen(false);
    setMoreOpen(false);
  }, []);

  const openAnalytics = useCallback(
    (tab: "impact" | "reported" | "route" | "case-files" | "maneuvers" | "sindoor-replay" = "impact") => {
      setWhyPanelOpen(false);
      setActivityDrawerOpen(false);
      setAboutOpen(false);
      setMoreOpen(false);
      setAnalyticsTab(tab);
      setAnalyticsOpen(true);
    },
    []
  );

  const openWhyPanel = useCallback((win?: ChhayaWindow) => {
    setAnalyticsOpen(false);
    setActivityDrawerOpen(false);
    setAboutOpen(false);
    setMoreOpen(false);
    if (win) {
      setSelectedSatellite(win.satellite);
      const peakTime = win.peak_utc ? Date.parse(win.peak_utc) : Date.parse(win.start_utc);
      setSelectedMs(peakTime);
      setSelectedWindowForWhy(win);
    }
    setWhyPanelOpen(true);
  }, []);

  const openActivityDrawer = useCallback(() => {
    setAnalyticsOpen(false);
    setWhyPanelOpen(false);
    setAboutOpen(false);
    setMoreOpen(false);
    setActivityDrawerOpen(true);
  }, []);

  const openAboutModal = useCallback(() => {
    setAnalyticsOpen(false);
    setWhyPanelOpen(false);
    setActivityDrawerOpen(false);
    setMoreOpen(false);
    setAboutOpen(true);
  }, []);

  const handleSelectWindow = useCallback((win: ChhayaWindow) => {
    openWhyPanel(win);
  }, [openWhyPanel]);

  const handleTimelineSelect = useCallback((win: ChhayaWindow) => {
    setSelectedSatellite(win.satellite);
    const peakTime = win.peak_utc ? Date.parse(win.peak_utc) : Date.parse(win.start_utc);
    setSelectedMs(peakTime);
    setSelectedWindowForWhy(win);
    setTimeout(() => {
      const el = document.getElementById(`window-card-${win.satellite}-${win.start_utc}`);
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }, []);
  const [isAddingWaypoints, setIsAddingWaypoints] = useState(false);
  const [, setRouteResult] = useState<RouteResponse | null>(null);

  const handleAddWaypoint = useCallback((lat: number, lon: number) => {
    setRouteWaypoints((prev) => [...prev, { lat, lon, name: `WP ${prev.length + 1}` }]);
  }, []);

  const handleSelectRouteDeparture = useCallback((depUtc: string, points: RouteSamplePoint[]) => {
    setSelectedRouteDeparture(depUtc);
    setRouteActivePoints(points);
  }, []);
  const [reported, setReported] = useState<ReportedPattern | null>(null);
  const [reportedLoading, setReportedLoading] = useState(false);
  const [reportedError, setReportedError] = useState("");

  const [aboutOpen, setAboutOpen] = useState(false);
  const [offline, setOffline] = useState(false);

  const requestId = useRef(0);
  const askRequestId = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Active clock tick every second
  useEffect(() => {
    setMounted(true);
    const initialNow = Date.now();
    setNowMs(initialNow);
    setSelectedMs(initialNow);
    try {
      const raw = sessionStorage.getItem("chhaya_user_activities");
      if (raw) setActivities(JSON.parse(raw) as UserActivity[]);
    } catch {
      // Keep the empty activity list if browser storage is unavailable or malformed.
    }
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const updateHeaderHeight = () => {
      document.documentElement.style.setProperty("--header-h", `${Math.ceil(header.getBoundingClientRect().height)}px`);
    };
    const observer = new ResizeObserver(updateHeaderHeight);
    updateHeaderHeight();
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!analyticsOpen && !moreOpen && !whyPanelOpen && !activityDrawerOpen && !aboutOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeAllDrawers();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [analyticsOpen, moreOpen, whyPanelOpen, activityDrawerOpen, aboutOpen, closeAllDrawers]);

  // Coordinated fetch with AbortController
  const load = useCallback(
    async (
      targetSite: DemoSite,
      targetHours: number,
      targetEmitting: boolean,
      targetAsOf: string | null = asOf,
    ) => {
      const id = ++requestId.current;
      askRequestId.current += 1;
      setAskLoading(false);
      setAskError("");

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setPositionLoading(true);
      setError("");
      setPositionError("");
      setBriefError("");
      setLlmBrief(null);
      setLlmBriefError("");
      setLlmBriefLoading(false);

      try {
        const [exposure, orbitResult] = await Promise.allSettled([
          analyzeDemoSite(targetSite, targetHours, targetEmitting, controller.signal, targetAsOf),
          getChhayaPositions(targetHours, 300, controller.signal, targetAsOf),
        ]);

        if (id !== requestId.current) return;

        if (exposure.status === "fulfilled") {
          setResult(exposure.value);
          setLastUpdatedMs(Date.now());
          const generated = targetAsOf
            ? Date.parse(targetAsOf)
            : Date.parse(exposure.value.generated_utc);
          setSelectedMs(Number.isFinite(generated) ? generated : Date.now());
        } else {
        if (!(exposure.reason instanceof DOMException && exposure.reason.name === "AbortError")) {
          setError(exposure.reason instanceof Error ? exposure.reason.message : "Site analysis failed.");
        }
      }
      setLoading(false);

      if (orbitResult.status === "fulfilled") {
        setPositions(orbitResult.value);
      } else {
        if (!(orbitResult.reason instanceof DOMException && orbitResult.reason.name === "AbortError")) {
          setPositionError(orbitResult.reason instanceof Error ? orbitResult.reason.message : "Orbit positions unavailable.");
        }
      }
      setPositionLoading(false);

      if (exposure.status === "fulfilled") {
        try {
          const checked = await checkChhayaBrief(exposure.value, controller.signal);
          if (id === requestId.current) setBrief(checked);
        } catch (cause) {
          if (id === requestId.current && !(cause instanceof DOMException && cause.name === "AbortError")) {
            setBriefError(cause instanceof Error ? cause.message : "Briefing unavailable.");
          }
        }
      }
    } catch (cause) {
      if (id === requestId.current && !(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(cause instanceof Error ? cause.message : "Unable to load analysis.");
        setLoading(false);
        setPositionLoading(false);
      }
    }
  }, [asOf]);

  // Initial load
  useEffect(() => {
    void load(site, hours, emitting);
    return () => {
      requestId.current += 1;
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [load, site, hours, emitting]);

  const handleSetAsOf = useCallback(
    (newAsOf: string | null) => {
      setAsOf(newAsOf);
      if (newAsOf) {
        const ms = Date.parse(newAsOf);
        if (Number.isFinite(ms)) setSelectedMs(ms);
      } else {
        setSelectedMs(Date.now());
      }
      void load(site, hours, emitting, newAsOf);
    },
    [site, hours, emitting, load],
  );

  // Auto-refresh every 10 minutes (only in live mode)
  useEffect(() => {
    if (asOf) return;
    const refreshTimer = window.setInterval(() => {
      void load(site, hours, emitting, null);
    }, 10 * 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [load, site, hours, emitting, asOf]);

  // Handle Preset selection
  const handleSelectPreset = (presetId: string) => {
    const found = DEMO_SITES.find((s) => s.id === presetId);
    if (!found) return;
    setSite(found);
    setInputLat(found.lat.toFixed(4));
    setInputLon(found.lon.toFixed(4));
    setCoordError("");
  };

  // Handle manual Coordinate Analysis
  const handleAnalyzeCoordinates = () => {
    const lat = parseFloat(inputLat);
    const lon = parseFloat(inputLon);

    if (isNaN(lat) || lat < -90 || lat > 90) {
      setCoordError("Latitude must be between -90 and 90.");
      return;
    }
    if (isNaN(lon) || lon < -180 || lon > 180) {
      setCoordError("Longitude must be between -180 and 180.");
      return;
    }
    setCoordError("");
    const customSite: DemoSite = {
      id: "custom-site",
      name: `Custom (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
      lat,
      lon,
      note: "User specified coordinates · In-session only",
    };
    setSite(customSite);
  };

  // Browser Geolocation ("Use my location")
  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoError("Geolocation is not supported by your browser.");
      return;
    }
    setGeoLoading(true);
    setGeoError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        setInputLat(lat.toFixed(4));
        setInputLon(lon.toFixed(4));
        setCoordError("");
        const geoSite: DemoSite = {
          id: "my-location",
          name: "My Location",
          lat,
          lon,
          note: "Browser geolocation · In-session only (not stored)",
        };
        setSite(geoSite);
      },
      (err) => {
        setGeoLoading(false);
        setGeoError(err.message || "Location access denied. Enter coordinates manually.");
      },
      { timeout: 10000, enableHighAccuracy: false }
    );
  };

  // Click on globe to set location
  const handlePickLocation = useCallback((lat: number, lon: number) => {
    setInputLat(lat.toFixed(4));
    setInputLon(lon.toFixed(4));
    setCoordError("");
    const pinnedSite: DemoSite = {
      id: "globe-pin",
      name: `Pinned (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
      lat,
      lon,
      note: "Selected via 3D globe click · In-session only",
    };
    setSite(pinnedSite);
  }, []);

  const risk = useMemo(() => currentRisk(result, selectedMs), [result, selectedMs]);
  const nextHigh = result?.next_high_exposure_utc ?? null;
  const windowCount = result?.windows.length ?? 0;

  // Header status badge: QUIET until HH:MM (green) or OPTICAL-EFFECTIVE NOW / SAR-EFFECTIVE NOW (red)
  const headerStatus = useMemo(() => {
    if (!result) return { text: "EVALUATING…", type: "quiet", sat: null };

    // Active observation windows happening right now
    const active = result.windows.filter((w) => {
      const s = Date.parse(w.start_utc);
      const e = Date.parse(w.end_utc);
      return nowMs >= s && nowMs <= e;
    });

    // Emission-only windows count as effective only when the site is modelled as emitting.
    const effectiveActive = active.filter((window) => isEffectiveWindow(window, emitting));

    if (effectiveActive.length > 0) {
      const optical = effectiveActive.find((w) => w.sensor === "OPTICAL");
      if (optical) {
        return { text: "OPTICAL-EFFECTIVE NOW", type: "danger", sat: optical.satellite };
      }
      const sar = effectiveActive.find((w) => w.sensor === "SAR");
      if (sar) {
        return { text: "SAR-EFFECTIVE NOW", type: "danger", sat: sar.satellite };
      }
      const rf = effectiveActive.find((w) => w.sensor === "RF");
      if (rf) {
        return { text: "RF-EFFECTIVE NOW", type: "emission", sat: rf.satellite };
      }
      return {
        text: `${effectiveActive[0].sensor}-EFFECTIVE NOW`,
        type: "danger",
        sat: effectiveActive[0].satellite,
      };
    }

    const rfActiveWithoutEmissions = !emitting && active.some((w) => w.sensor === "RF");
    if (rfActiveWithoutEmissions) {
      return { text: "QUIET (RF pass underway, no emissions modelled)", type: "quiet", sat: null };
    }

    // Currently quiet: use the next effective-window start as the quiet interval end.
    const upcomingEffective = result.windows
      .filter((window) => Date.parse(window.start_utc) > nowMs && isEffectiveWindow(window, emitting))
      .sort((a, b) => Date.parse(a.start_utc) - Date.parse(b.start_utc));

    if (upcomingEffective.length > 0) {
      const nextTime = formatTimeShort(upcomingEffective[0].start_utc, timezone);
      return { text: `QUIET until ${nextTime}`, type: "quiet", sat: null };
    }

    return { text: "QUIET (No upcoming effective window)", type: "quiet", sat: null };
  }, [result, nowMs, timezone, emitting]);

  const quietCard = useMemo(() => {
    if (!result) return { countdown: "—", caption: "Waiting for analysis" };
    const effective = result.windows
      .filter((window) => isEffectiveWindow(window, emitting))
      .map((w) => ({ start: Date.parse(w.start_utc), end: Date.parse(w.end_utc) }))
      .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end))
      .sort((a, b) => a.start - b.start);
    const active = effective.filter((w) => w.start <= nowMs && nowMs <= w.end);
    if (active.length === 0) {
      const next = effective.find((w) => w.start > nowMs);
      return next
        ? { countdown: `Now until ${formatTimeBare(next.start, timezone)}`, caption: "Currently quiet · modelled" }
        : { countdown: "Now · no upcoming effective window", caption: "Currently quiet · modelled" };
    }

    let quietStartsAt = Math.max(...active.map((w) => w.end));
    let extended = true;
    while (extended) {
      extended = false;
      for (const window of effective) {
        if (window.start <= quietStartsAt && window.end > quietStartsAt) {
          quietStartsAt = window.end;
          extended = true;
        }
      }
    }
    return {
      countdown: countdown(new Date(quietStartsAt).toISOString(), nowMs),
      caption: `Next quiet start · ${formatTimeBare(quietStartsAt, timezone)}`,
    };
  }, [result, nowMs, timezone, emitting]);

  // Overall freshness calculation
  const freshnessStatus = useMemo(() => {
    if (loading || positionLoading) return { label: "REFRESHING", type: "loading" };
    if (!lastUpdatedMs || nowMs - lastUpdatedMs > 15 * 60 * 1000) {
      return { label: "STALE", type: "stale" };
    }
    const hasCached = result?.freshness.tles.some((t) => t.source.includes("CACHED")) || result?.freshness.cloud_source.includes("CACHED");
    return hasCached ? { label: "CACHED", type: "cached" } : { label: "LIVE", type: "live" };
  }, [loading, positionLoading, lastUpdatedMs, nowMs, result]);

  const handleGenerateBrief = async () => {
    if (!result) return;
    setLlmBriefLoading(true);
    setLlmBriefError("");
    try {
      const response = await generateChhayaBrief(result);
      setLlmBrief(response);
    } catch (err) {
      setLlmBriefError(err instanceof Error ? err.message : "Failed to generate briefing.");
    } finally {
      setLlmBriefLoading(false);
    }
  };

  const ask = async (suggested?: string) => {
    const q = (suggested ?? question).trim();
    if (!q || !result) return;
    const id = ++askRequestId.current;
    const resultRequestId = requestId.current;
    setAskLoading(true);
    setAskError("");
    try {
      const response = await askChhaya(q, result);
      if (id !== askRequestId.current || resultRequestId !== requestId.current) return;
      setConversation((items) => [...items, { q, response }]);
      if (!suggested) setQuestion("");
    } catch (cause) {
      if (id === askRequestId.current && resultRequestId === requestId.current) {
        setAskError(cause instanceof Error ? cause.message : "Contextual answer is unavailable.");
      }
    } finally {
      if (id === askRequestId.current) setAskLoading(false);
    }
  };

  const showReported = async () => {
    openAnalytics("reported");
    if (reported || reportedLoading) return;
    setReportedLoading(true);
    setReportedError("");
    try {
      setReported(await getReportedPattern());
    } catch (cause) {
      setReportedError(cause instanceof Error ? cause.message : "Reported pattern unavailable.");
    } finally {
      setReportedLoading(false);
    }
  };

  if (offline) {
    return (
      <div className="offline-shell">
        <div className="offline-head">
          <strong>CHHAYA · Offline synthetic scenarios</strong>
          <button onClick={() => setOffline(false)}>Return to Live Chhaya Engine</button>
        </div>
        <SimulationConsole />
      </div>
    );
  }

  return (
    <main className="exposure-app">
      <header ref={headerRef} className="exposure-topbar">
        <div className="brand-lockup" title="CHHAYA · Public orbit advisory demo">
          <Image
            src="/logo.png"
            alt="CHHAYA"
            width={185}
            height={50}
            priority
            className="brand-logo-img"
          />
        </div>

        {/* Header Status Badge replacing 'Active / passed' */}
        <div className={`header-status-badge ${headerStatus.type}`} role="status" title={headerStatus.text}>
          <i className="status-pulse-dot" />
          <div className="status-badge-body">
            <small>CURRENT STATUS</small>
            <strong>{mounted ? headerStatus.text : "Checking status…"}</strong>
            {headerStatus.sat && <span className="status-sub-sat" title={headerStatus.sat}>{headerStatus.sat}</span>}
          </div>
        </div>

        <div className="top-countdown quiet-countdown" title={`Next quiet window: ${quietCard.caption}`}>
          <small>NEXT QUIET WINDOW</small>
          <strong title={quietCard.countdown} className="single-line-countdown">{mounted ? quietCard.countdown : "—"}</strong>
          <span title={quietCard.caption}>{quietCard.caption}</span>
        </div>

        <div className="top-countdown high-countdown" title={`Next high exposure: ${nextHigh ? formatTimeShort(nextHigh, timezone) : "No high window in period"}`}>
          <small>NEXT HIGH EXPOSURE</small>
          <strong>
            {mounted ? (countdown(nextHigh, nowMs) === "Pass underway" ? "Active / passed" : countdown(nextHigh, nowMs)) : "—"}
          </strong>
          <span>{nextHigh ? formatTimeShort(nextHigh, timezone) : "No high window in period"}</span>
        </div>

        <div className="score-block" title={`Exposure score ${result ? (result.exposure_score <= 1 ? result.exposure_score : (result.exposure_score / 100).toFixed(2)) : "unavailable"} out of 1`}>
          <small>EXPOSURE SCORE</small>
          <strong>{result ? `${result.exposure_score <= 1 ? result.exposure_score : (result.exposure_score / 100).toFixed(2)}/1` : "—"}</strong>
          <span>Calculated · advisory</span>
        </div>

        <div className="top-actions">
          {/* Timezone Toggle */}
          <button
            className="tz-toggle"
            title="Toggle between Indian Standard Time (IST) and Coordinated Universal Time (UTC)"
            onClick={() => setTimezone((tz) => (tz === "IST" ? "UTC" : "IST"))}
          >
            {timezone === "IST" ? "IST (UTC+5:30)" : "UTC"}
          </button>

          <button className="action-analytics" onClick={() => openAnalytics("impact")}>Analytics</button>
          <button
            className="action-about-icon"
            aria-label="About and limitations"
            title="About and limitations"
            onClick={openAboutModal}
          >
            ⓘ
          </button>
        </div>
      </header>

      {/* Keep this primary status banner directly below the sticky header. */}
      <div className="demo-banner">
        <span>PUBLIC ORBIT ENGINE</span>
        <span>
          Real-time access windows computed from CelesTrak TLEs and Open-Meteo forecasts. Shows what CAN observe a site, not what IS observing.
        </span>
        <div className="banner-refresh-group">
          <span className="refresh-status">{timeAgo(lastUpdatedMs, nowMs)}</span>
          <button className="refresh-btn" disabled={loading} onClick={() => void load(site, hours, emitting)}>
            {loading ? "Refreshing…" : "Refresh now"}
          </button>
        </div>
      </div>

      {/* Historical replay state follows the primary engine banner in document flow. */}
      {(result?.historical || asOf) && (
        <div className="historical-replay-banner">
          <div className="historical-banner-content">
            <span className="historical-badge">⚠️ HISTORICAL REPLAY</span>
            <strong>Recomputed from archived orbit data (Epoch: {asOf ?? result?.as_of ?? "Historical"})</strong>
            <span className="historical-desc">Shows what an exposure forecast would have indicated at that epoch, not what was observed.</span>
          </div>
          <button className="historical-exit-btn" onClick={() => handleSetAsOf(null)}>Return to Live (Now)</button>
        </div>
      )}

<section className={`exposure-workspace ${railCollapsed ? "rail-collapsed" : ""}`}>
        {/* Left Side: Site Picker & Coordinates */}
        <aside className="site-panel">
          <div className="section-title">
            <div>
              <small>SITE SELECTION</small>
              <h2>Observation site</h2>
            </div>
            <div className="site-title-actions">
              <span className="pill">INDIA PRESETS</span>
              <button
                type="button"
                className="rail-collapse-btn"
                onClick={() => {
                  setRailCollapsed(true);
                  setTimeout(() => window.dispatchEvent(new Event("resize")), 100);
                }}
                title="Collapse left rail to expand globe"
                aria-label="Collapse left rail"
              >
                ◀ Collapse
              </button>
            </div>
          </div>

          <label className="control-label">
            Indian civilian city presets
            <select
              value={DEMO_SITES.some((s) => s.id === site.id) ? site.id : "custom"}
              onChange={(e) => handleSelectPreset(e.target.value)}
            >
              {DEMO_SITES.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} ({preset.lat.toFixed(2)}°, {preset.lon.toFixed(2)}°)
                </option>
              ))}
              {!DEMO_SITES.some((s) => s.id === site.id) && <option value="custom">Custom site coordinates</option>}
            </select>
          </label>

          <div className="coord-inputs">
            <div className="coord-row">
              <label className="control-label">
                Latitude (-90..90)
                <input
                  type="number"
                  step="0.0001"
                  min="-90"
                  max="90"
                  value={inputLat}
                  onChange={(e) => setInputLat(e.target.value)}
                  placeholder="e.g. 28.6139"
                />
              </label>
              <label className="control-label">
                Longitude (-180..180)
                <input
                  type="number"
                  step="0.0001"
                  min="-180"
                  max="180"
                  value={inputLon}
                  onChange={(e) => setInputLon(e.target.value)}
                  placeholder="e.g. 77.2090"
                />
              </label>
            </div>
            {coordError && <p className="coord-error" role="alert">{coordError}</p>}
            <button className="primary-button coord-analyze-btn" disabled={loading} onClick={handleAnalyzeCoordinates}>
              {loading ? "Analyzing site…" : "Analyze coordinates"}
            </button>
          </div>

          <button className="geo-btn" disabled={geoLoading} onClick={handleUseMyLocation}>
            {geoLoading ? "Detecting location…" : "📍 Use my location"}
          </button>
          {geoError && <p className="coord-error" role="alert">{geoError}</p>}
          <small className="geo-privacy-note">Browser geolocation is used in-session only and is never stored.</small>

          <label className="control-label">
            Forecast horizon
            <select value={hours} onChange={(event) => setHours(Number(event.target.value))}>
              <option value={24}>24 hours (Recommended)</option>
              <option value={48}>48 hours</option>
              <option value={72}>72 hours</option>
            </select>
          </label>

          <label className="toggle-row">
            <span>
              <strong>RF-emitting active</strong>
              <small>Simulates site radio/radar emissions for RF pass weighting</small>
            </span>
            <input type="checkbox" checked={emitting} onChange={(event) => setEmitting(event.target.checked)} />
          </label>

          {/* Time Machine / Orbit Epoch Control */}
          <div className="time-machine-group">
            <div className="section-title" style={{ marginBottom: 4 }}>
              <div>
                <small>ORBIT REPLAY EPOCH</small>
                <h3 style={{ fontSize: 13, margin: 0, color: "#f0f6fc" }}>Time machine</h3>
              </div>
              {asOf && <span className="time-machine-active-badge">Historical</span>}
            </div>
            <div className="time-machine-presets">
              <button
                type="button"
                className={`time-preset-btn ${!asOf ? "active" : ""}`}
                onClick={() => handleSetAsOf(null)}
              >
                Now (Live)
              </button>
              <button
                type="button"
                className={`time-preset-btn ${asOf === "2025-05-06T00:00:00Z" ? "active" : ""}`}
                onClick={() => {
                  const jamnagar = DEMO_SITES.find((s) => s.id === "jamnagar");
                  if (jamnagar) {
                    setSite(jamnagar);
                    setInputLat(jamnagar.lat.toFixed(4));
                    setInputLon(jamnagar.lon.toFixed(4));
                  }
                  handleSetAsOf("2025-05-06T00:00:00Z");
                }}
              >
                6 May 2025 (Sindoor)
              </button>
            </div>
            <div className="custom-epoch-input">
              <input
                type="text"
                placeholder="YYYY-MM-DDTHH:MM:SSZ"
                value={customEpochInput}
                onChange={(e) => setCustomEpochInput(e.target.value)}
                className="epoch-text-input"
              />
              <button
                type="button"
                className="apply-epoch-btn"
                onClick={() => {
                  if (customEpochInput.trim()) {
                    handleSetAsOf(customEpochInput.trim());
                  }
                }}
              >
                Set Epoch
              </button>
            </div>
          </div>

          {/* What-If Orbit & Reach Controls */}
          <WhatIfPanel
            isActive={whatIfActive}
            onToggleActive={setWhatIfActive}
            satellite={whatIfSat}
            onSelectSatellite={handleSelectWhatIfSat}
            deltaA={whatIfDeltaA}
            onChangeDeltaA={setWhatIfDeltaA}
            reachKm={whatIfReach}
            onChangeReachKm={setWhatIfReach}
            loading={whatIfLoading}
            result={whatIfResult}
            error={whatIfError}
            onReset={handleResetWhatIf}
            availableSatellites={AVAILABLE_WHATIF_SATELLITES}
          />

          <div className="site-coordinates">
            <small>CURRENT EVALUATION SITE</small>
            <p>{site.name}</p>
            <span>{site.lat.toFixed(4)}° N, {site.lon.toFixed(4)}° E</span>
            <small className="site-note-text">{site.note}</small>
          </div>

          <p className="panel-disclaimer">
            Advisory planning note for human review. Public orbit geometry only.
          </p>
        </aside>

        {/* Center: Real-Time 3D Globe */}
        <section className="globe-panel">
          <div className="globe-heading">
            <div className="globe-heading-left">
              {railCollapsed && (
                <button
                  type="button"
                  className="rail-expand-btn"
                  onClick={() => {
                    setRailCollapsed(false);
                    setTimeout(() => window.dispatchEvent(new Event("resize")), 100);
                  }}
                  title="Show site controls rail"
                  aria-label="Show site controls rail"
                >
                  ▶ Show site controls
                </button>
              )}
              <div className="globe-monitored-site" title={`Monitored site: ${site.name} · ${site.note}`}>
                <small>MONITORED SITE</small>
                <strong>{site.name}</strong>
                <span title={site.note}>{site.note}</span>
              </div>
              <div className="globe-heading-divider" />
              <div>
                <small>REAL-TIME 3D ORBIT TRACKING</small>
                <h2>Satellite visibility & orbit geometry</h2>
              </div>
            </div>
            <div className="risk-indicator">
              <i style={{ background: riskColor[risk] }} />
              {risk === "QUIET" ? "No effective access window at selected time" : `Modelled ${risk.toLowerCase()} pass`}
            </div>
          </div>

          <div className="globe-stage">
            <ExposureGlobe
              site={site}
              positions={positions}
              selectedTimeMs={selectedMs}
              risk={risk}
              selectedSatellite={selectedSatellite}
              onSelectSatellite={setSelectedSatellite}
              onPickLocation={handlePickLocation}
              routeMode={analyticsOpen && analyticsTab === "route"}
              whatIfScenario={whatIfActive && whatIfResult ? whatIfResult.scenario : null}
              routeWaypoints={routeWaypoints}
              routePoints={routeActivePoints}
              routeActiveTimeMs={routeActiveTimeMs}
              onAddWaypoint={handleAddWaypoint}
              upcomingSatellites={next3Sats}
            />
            {positionLoading && <div className="map-toast skeleton">Propagating public orbit ephemeris…</div>}
            {positionError && (
              <div className="map-toast map-error" role="alert">
                Orbit tracks unavailable: {positionError}
              </div>
            )}
            {selectedSatellite && (
              <div className="selected-sat">
                Selected orbit · {selectedSatellite}
              </div>
            )}
          </div>

          <div className="globe-foot">
            <span>
              <i className="site-dot" />Monitored site: {site.name} ({site.lat.toFixed(2)}°, {site.lon.toFixed(2)}°)
            </span>
            <span>Clock multiplier: 1x (Real-time). Click anywhere on the globe to analyze a new site.</span>
          </div>
        </section>

        {/* Right Side: Windows, Provenance & Grounded QA */}
        <aside className="advisory-side">
          <section className="right-section">
            <div className="section-title">
              <div>
                <small>{hours}-HOUR OUTLOOK</small>
                <h2>Observation windows</h2>
              </div>
              <span className="count-pill">{windowCount}</span>
            </div>

            {loading && (
              <div className="skeleton-cards">
                <div className="skeleton-card skeleton" />
                <div className="skeleton-card skeleton" />
                <div className="skeleton-card skeleton" />
              </div>
            )}

            {error && (
              <div className="inline-error" role="alert">
                <strong>Analysis unavailable</strong>
                <p>{error}</p>
                <button onClick={() => void load(site, hours, emitting)}>Retry</button>
                <button onClick={() => setOffline(true)}>Open offline mode</button>
              </div>
            )}

            {!loading && !error && result?.windows.length === 0 && (
              <p className="inline-state">
                No modeled windows found for this horizon and site. Check freshness status below.
              </p>
            )}

            <div className="window-list">
              {result?.windows.slice(0, 15).map((window) => {
                const isActive = nowMs >= Date.parse(window.start_utc) && nowMs <= Date.parse(window.end_utc);
                return (
                  <button
                    id={`window-card-${window.satellite}-${window.start_utc}`}
                    className={`window-card ${selectedSatellite === window.satellite ? "selected" : ""} ${isActive ? "card-active" : ""}`}
                    key={`${window.satellite}-${window.start_utc}`}
                    onClick={() => {
                      handleSelectWindow(window);
                    }}
                  >
                    <span className="window-card-top">
                      <i style={{ background: riskColor[window.risk] }} />
                      {window.sensor}
                      <b>{window.risk}</b>
                      {isActive && <span className="active-now-badge"><i className="active-now-dot" /> ACTIVE</span>}
                    </span>
                    <strong>{window.satellite}</strong>
                    <span>{formatTimeLabel(window.start_utc, timezone)}</span>
                    <div className="badges">
                      <em>{confidenceLabel(window.pass_confidence)}</em>
                      <em>{confidenceLabel(window.spec_confidence)}</em>
                      {window.reach_km !== undefined && (
                        <em className="reach-badge" title={`Reach: ${window.reach_km} km (${window.reach_basis || "assumption"})`}>
                          Reach {window.reach_km} km
                        </em>
                      )}
                      {window.reach_confidence && (
                        <em className={`confidence-badge badge-${window.reach_confidence.toLowerCase()}`}>
                          {window.reach_confidence}
                        </em>
                      )}
                      {window.uncertainty_s > 0 && <em>±{window.uncertainty_s}s drift</em>}
                    </div>
                    <small>{sensorNote(window.sensor, window.risk)}</small>
                    <span className="why-rating-trigger">Why this rating ℹ</span>
                  </button>
                );
              })}
            </div>
            {(result?.windows.length ?? 0) > 15 && (
              <p className="muted-copy">Showing first 15 of {result?.windows.length} returned windows. Scrub timeline below for all.</p>
            )}
          </section>

          {/* Freshness & Provenance */}
          <section className="right-section freshness-section">
            <div className="section-title">
              <div>
                <small>PROVENANCE & INTEGRITY</small>
                <h2>Source freshness</h2>
              </div>
              <span className={`freshness-chip ${freshnessStatus.type}`}>
                {freshnessStatus.label}
              </span>
            </div>

            {positionLoading && <p className="inline-state skeleton">Checking live CelesTrak TLE freshness…</p>}

            {result?.freshness.tles.map((tle) => (
              <div className="freshness-row" key={tle.satellite}>
                <span>{tle.satellite}</span>
                <b>
                  {Number.isFinite(tle.tle_age_days)
                    ? `${tle.tle_age_days.toFixed(1)} d old`
                    : "Age unknown"}
                </b>
                <small>
                  Source: {tle.source} · {tle.tle_age_days > 2.0 ? "Stale drift caveat applies" : "Fresh element set"}
                </small>
              </div>
            ))}

            <div className="freshness-row">
              <span>Cloud forecast</span>
              <b>{result?.freshness.cloud_source ?? "Unavailable"}</b>
              <small>Open-Meteo hourly cloud forecast API (4-day window)</small>
            </div>

            {result?.skipped.map((item) => (
              <p className="skipped-note" key={item}>Skipped satellite: {item}</p>
            ))}

            <p className="confidence-note">
              Confidence labels: <strong>Computed</strong> (exact orbit geometry), <strong>Estimated</strong> (public catalog bounds), <strong>Unverified</strong> (unconfirmed specs).
            </p>
          </section>

          {/* Grounded Briefing & Deterministic Q&A */}
          <section className="right-section briefing-section">
            <div className="section-title">
              <div>
                <small>NUMERICALLY GROUNDED</small>
                <h2>Operational briefing</h2>
              </div>
              {llmBrief ? (
                llmBrief.source === "llm" ? (
                  <span className="brief-badge llm-badge">LLM · grounded</span>
                ) : (
                  <span className="brief-badge template-fallback-badge">
                    Template fallback ({llmBrief.fallback_reason ?? "fallback"})
                  </span>
                )
              ) : (
                <span className="grounded-badge">{brief?.grounded ? "Instant template" : "UNGROUNDED"}</span>
              )}
            </div>

            {briefError && <p className="inline-error" role="alert">Briefing unavailable: {briefError}</p>}
            {llmBriefError && <p className="inline-error" role="alert">LLM briefing unavailable: {llmBriefError}</p>}

            {(!brief && !briefError) || llmBriefLoading ? (
              <div className="skeleton-cards">
                <div className="skeleton-card skeleton" />
              </div>
            ) : (
              <>
                <p className="brief-copy">{llmBrief ? llmBrief.brief : brief?.brief ?? "No briefing available."}</p>
                <p className="template-note">
                  {llmBrief
                    ? llmBrief.source === "llm"
                      ? `Grounded LLM briefing (${llmBrief.model ?? "llama-3.3-70b-versatile"}). Facts verified in ${llmBrief.attempts} attempt(s).`
                      : `Template fallback applied (${llmBrief.fallback_reason}). Plain deterministic facts.`
                    : "Instant deterministic template. Click below to request a grounded Groq LLM briefing."}
                </p>
                <button
                  className="primary-button generate-brief-btn"
                  disabled={!result || llmBriefLoading}
                  onClick={handleGenerateBrief}
                >
                  {llmBriefLoading ? "Generating grounded LLM briefing…" : "Generate briefing"}
                </button>
              </>
            )}

            <h3>Ask about this result <span className="engine-badge">GROUNDED Q&A</span></h3>
            <div className="ask-suggestions">
              {["Next quiet window", "How many passes", "Am I exposed at 05:00 IST?"].map((suggestion) => (
                <button
                  key={suggestion}
                  disabled={!result || askLoading}
                  onClick={() => void ask(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>

            <form
              className="question-form"
              onSubmit={(event) => {
                event.preventDefault();
                void ask();
              }}
            >
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask e.g. 'how many passes' or 'exposed at 14:00 IST?'"
                aria-label="Ask a question about this exposure analysis"
                disabled={!result || askLoading}
              />
              <button disabled={!result || !question.trim() || askLoading}>
                {askLoading ? "…" : "Ask"}
              </button>
            </form>

            {askError && (
              <p className="inline-error" role="alert">
                Answer unavailable: {askError} <button onClick={() => void ask()}>Retry</button>
              </p>
            )}

            <div className="conversation" aria-live="polite">
              {conversation.map((item, index) => (
                <article key={`${index}-${item.q}`}>
                  <strong>You · {item.q}</strong>
                  <p>{item.response.answer}</p>
                  <div className="answer-meta">
                    <span>Intent: {item.response.intent}</span>
                    <span className="engine-badge">{item.response.source ?? "ENGINE"}</span>
                  </div>
                  <small>{item.response.disclaimer}</small>
                </article>
              ))}
            </div>
          </section>
        </aside>
      </section>

      {/* Section 2 (dock): full-width section BELOW section 1 in normal document flow */}
      <section className="exposure-dock" aria-label="Horizon observation dock">
        <div className="dock-header">
          <div className="dock-heading-text">
            <small>OBSERVATION DOCK · HORIZON ANALYSIS</small>
            <h2>Exposure Timeline & 24h Clock</h2>
          </div>
          <div className="dock-tabs-bar">
            <div className="dock-tabs" role="tablist">
              <button
                role="tab"
                aria-selected={dockTab === "timeline"}
                className={`dock-tab ${dockTab === "timeline" ? "dock-tab-active" : ""}`}
                onClick={() => setDockTab("timeline")}
              >
                Timeline view
              </button>
              <button
                role="tab"
                aria-selected={dockTab === "clock"}
                className={`dock-tab ${dockTab === "clock" ? "dock-tab-active" : ""}`}
                onClick={() => setDockTab("clock")}
              >
                Exposure Clock (24h Dial)
              </button>
            </div>
            {dockTab === "clock" && (
              <div className="dock-quick-actions">
                <button
                  className="small-btn add-act-trigger"
                  onClick={openActivityDrawer}
                >
                  + Manage activities ({activities.length}/8)
                </button>
              </div>
            )}
          </div>
        </div>

        {dockTab === "timeline" ? (
          <>
            <div className="timeline-heading">
              <div>
                <small>TIMELINE HORIZON · MOVING NOW MARKER</small>
                <h2>Satellite pass windows & exposure profile</h2>
              </div>
              <span>Selected time: {formatTimeLabel(selectedMs, timezone)}</span>
            </div>
            <Timeline
              result={result}
              selectedMs={selectedMs}
              nowMs={nowMs}
              timezone={timezone}
              selectedSatellite={selectedSatellite}
              onSelect={setSelectedMs}
              onSatellite={setSelectedSatellite}
              onSelectWindow={handleTimelineSelect}
              whatIfResult={whatIfActive ? whatIfResult : null}
              onResetWhatIf={handleResetWhatIf}
            />
          </>
        ) : (
          <ExposureClock
            windows={result?.windows ?? []}
            horizonHours={hours}
            generatedUtc={result?.generated_utc ?? new Date().toISOString()}
            nowMs={nowMs}
            timezone={timezone}
            selectedWindow={selectedWindowForWhy}
            onSelectWindow={handleTimelineSelect}
            activities={activities}
            onOpenActivityDrawer={openActivityDrawer}
            onOpenWhyPanel={() => {}}
            whatIfResult={whatIfActive ? whatIfResult : null}
            onResetWhatIf={handleResetWhatIf}
          />
        )}
      </section>

      {/* User Activity Drawer */}
      <ActivityDrawer
        isOpen={activityDrawerOpen}
        onClose={() => setActivityDrawerOpen(false)}
        activities={activities}
        onSaveActivities={handleSaveActivities}
        horizonDays={Math.max(1, Math.min(4, Math.ceil(hours / 24)))}
      />

      {/* Why This Rating Explainability Drawer */}
      <WhyRatingPanel
        window={selectedWindowForWhy}
        isOpen={whyPanelOpen}
        onClose={() => setWhyPanelOpen(false)}
        timezone={timezone}
      />

      {/* Analytics Drawer */}
      {analyticsOpen && (
        <div
          className="drawer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAnalyticsOpen(false);
          }}
        >
          <aside className={`analytics-drawer ${drawerExpanded ? "drawer-expanded" : ""}`} aria-label="Analysis details">
            <div className="drawer-heading">
              <div>
                <small>SITE EXPOSURE METRICS</small>
                <h2>Analytics drawer</h2>
              </div>
              <div className="drawer-heading-actions">
                {analyticsTab === "route" && <button className="drawer-expand-button" aria-expanded={drawerExpanded} onClick={() => setDrawerExpanded((expanded) => !expanded)}>{drawerExpanded ? "Collapse" : "Expand"}</button>}
                <button onClick={() => setAnalyticsOpen(false)} aria-label="Close analytics">×</button>
              </div>
            </div>

            <div className="drawer-tabs" role="tablist">
              <button
                role="tab"
                aria-selected={analyticsTab === "impact"}
                onClick={() => setAnalyticsTab("impact")}
              >
                Impact metrics
              </button>
              <button
                role="tab"
                aria-selected={analyticsTab === "reported"}
                onClick={() => {
                  setAnalyticsTab("reported");
                  void showReported();
                }}
              >
                Sindoor pattern
              </button>
              <button
                role="tab"
                aria-selected={analyticsTab === "route"}
                onClick={() => setAnalyticsTab("route")}
              >
                Route planner
              </button>
              <button
                role="tab"
                aria-selected={analyticsTab === "case-files"}
                onClick={() => setAnalyticsTab("case-files")}
              >
                Case files
              </button>
              <button
                role="tab"
                aria-selected={analyticsTab === "maneuvers"}
                onClick={() => setAnalyticsTab("maneuvers")}
              >
                Maneuver watch
              </button>
              <button
                role="tab"
                aria-selected={analyticsTab === "sindoor-replay"}
                onClick={() => setAnalyticsTab("sindoor-replay")}
              >
                Sindoor replay
              </button>
            </div>

            <div className="drawer-content">
            {analyticsTab === "impact" ? (
              <>
                <div className="drawer-metrics">
                  <article>
                    <small>Exposure score</small>
                    <strong>{result ? `${result.exposure_score <= 1 ? result.exposure_score : (result.exposure_score / 100).toFixed(2)}` : "—"}<em>/1</em></strong>
                  </article>
                  <article>
                    <small>Modeled windows</small>
                    <strong>{result?.windows.length ?? "—"}</strong>
                  </article>
                  <article>
                    <small>Current risk class</small>
                    <strong>{risk}</strong>
                  </article>
                  <article>
                    <small>Quiet hours</small>
                    <strong>{result?.quiet_hours ? `${result.quiet_hours} h` : "—"}</strong>
                  </article>
                </div>

                <h3>Engine impact breakdown</h3>
                {result?.impact ? (
                  <>
                    <div className="impact-grid">
                      {([
                        ["Hours analysed", `${result.impact.hours_analysed} h`],
                        ["Optical passes", result.impact.optical_passes],
                        ["Optical usable (forecast cloud)", result.impact.optical_usable_under_forecast_cloud],
                        ["Optical limited by night/cloud", result.impact.optical_limited_by_night_or_cloud],
                        ["SAR radar passes", result.impact.sar_passes],
                        ["RF-sensing passes", result.impact.rf_sensing_passes],
                        ["Quiet-window hours", `${result.impact.quiet_window_hours} h`],
                        ["Exposure score", `${result.impact.exposure_score} / 100`],
                      ] as const).map(([label, value]) => (
                        <article key={label}>
                          <small>{label}</small>
                          <strong>{value}</strong>
                        </article>
                      ))}
                    </div>
                    <p className="impact-caption">{result.impact.note}</p>
                  </>
                ) : (
                  <p className="inline-state">
                    {result ? "Impact metrics not included in response." : "Run a site analysis to load impact metrics."}
                  </p>
                )}
                <p className="panel-disclaimer">
                  Impact counts are computed deterministically by the backend engine; no client-side estimations.
                </p>
              </>
            ) : analyticsTab === "reported" ? (
              <section className="reported-content">
                <h3>{reported?.title ?? "Reported pattern: Operation Sindoor (May 2025)"}</h3>
                {reported?.note && <p className="reported-note">{reported.note}</p>}
                {reportedLoading && <p className="inline-state skeleton">Loading reported documentation…</p>}
                {reportedError && (
                  <div className="inline-error" role="alert">
                    Could not load: {reportedError}
                    <button onClick={() => { setReported(null); void showReported(); }}>Retry</button>
                  </div>
                )}
                {reported &&
                  reported.items.map((item) => (
                    <article className="reported-item" key={item.id}>
                      <span className="reported-badge">Reported, not recomputed</span>
                      <p>{item.claim}</p>
                      {item.catalog_match.length > 0 && (
                        <div className="reported-matches">
                          {item.catalog_match.map((satellite) => (
                            <button
                              key={satellite}
                              onClick={() => {
                                setSelectedSatellite(satellite);
                                const match = result?.windows.find((w) => w.satellite.includes(satellite));
                                if (match) setSelectedMs(Date.parse(match.start_utc));
                                setAnalyticsOpen(false);
                              }}
                            >
                              Show {satellite} orbit track
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="reported-sources">
                        {item.sources
                          .filter((source) => {
                            try {
                              return new URL(source.url).protocol === "https:";
                            } catch {
                              return false;
                            }
                          })
                          .map((source) => (
                            <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>
                              {source.name} ↗
                            </a>
                          ))}
                      </div>
                    </article>
                  ))}
              </section>
            ) : analyticsTab === "case-files" ? (
              <CaseFilesView />
            ) : analyticsTab === "maneuvers" ? (
              <ManeuverWatchView />
            ) : analyticsTab === "sindoor-replay" ? (
              <SindoorReplayView />
            ) : (
              <RoutePlannerPanel
                timezone={timezone}
                onSelectDeparture={handleSelectRouteDeparture}
                selectedDepartureUtc={selectedRouteDeparture}
                onTimeScrub={setRouteActiveTimeMs}
                routeWaypoints={routeWaypoints}
                setRouteWaypoints={setRouteWaypoints}
                isAddingWaypoints={isAddingWaypoints}
                setIsAddingWaypoints={setIsAddingWaypoints}
                onRouteResultChange={setRouteResult}
              />
            )}
            </div>
          </aside>
        </div>
      )}

      {/* Limitations Modal */}
      {aboutOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAboutOpen(false);
          }}
        >
          <section className="about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
            <div className="drawer-heading">
              <div>
                <small>CHHAYA · DEMO SCOPE & BOUNDARIES</small>
                <h2 id="about-title">About and limitations</h2>
              </div>
              <button onClick={() => setAboutOpen(false)} aria-label="Close about">×</button>
            </div>
            <p>
              <strong>Coordinates & Planning:</strong> Coordinates are used strictly for in-session exposure planning with public data. The tool shows what <em>CAN</em> observe a site, not what <em>IS</em> observing. Coordinates entered by users or obtained via browser geolocation are processed in memory and are never stored or logged.
            </p>
            <p>
              <strong>What can be modeled:</strong> Geometric access windows and line-of-sight visibility for civilian and public satellite catalog entries, calculated via SGP4 propagation from public CelesTrak TLEs and Open-Meteo hourly weather forecasts.
            </p>
            <p>
              <strong>Reach model:</strong> Sensor observation capability is modeled by ground reach distance from the sub-satellite point rather than off-nadir angles. Minimum elevation is computed deterministically as el = degrees(atan2(cos(θ) - R / (R + alt), sin(θ))) where θ = reach / R and R = 6,371 km. Seed specifications: Sentinel-2A at 145 km ground reach (<span className="badge-computed">Published</span> swath/2, ESA MSI), Sentinel-1A at 400 km (<span className="badge-estimated">Estimated</span> EW swath upper bound), and unverified entries default to 250 km (<span className="badge-unverified">Unverified</span>, sensitivity bounds 100–400 km). RF sensors retain their fixed 5° line-of-sight elevation threshold.
            </p>
            <p>
              <strong>What-If hypothetical modeling:</strong> <span className="hypothetical-badge">Hypothetical</span> The What-If feature illustrates how a hypothetical satellite orbit semi-major axis shift (Δa ∈ [-50, +50] km) or sensor ground reach override alters geometric pass timings and quiet intervals. <em>Illustration only. Does not predict any real maneuver.</em> No search or optimization algorithms are executed, and no tactical guidance is offered.
            </p>
            <p>
              <strong>What this does not establish:</strong> Sensor tasking, downlink availability, operational imagery collection, or confirmed military reconnaissance. An orbit pass does not indicate that an instrument was active or aimed at the site.
            </p>
            <p>
              <strong>Safety boundary:</strong> CHHAYA is an educational, transparent prototype. It contains no operational military surveillance analysis, real target tracking, or tactical route optimization.
            </p>
            <p>
              <strong>Route exposure planner:</strong> Routes and waypoints are modeled purely for in-session geometric line-of-sight exposure analysis against public satellite catalogs and public cloud forecasts to evaluate alternative departure times. User waypoints and coordinates are processed entirely in memory and are never stored or logged. No real military corridors, forward bases, or tactical installations are modeled or referenced.
            </p>
            <p>
              <strong>Historical replays & Time Machine:</strong> Historical replays show what an exposure forecast would have indicated at that epoch based on archived orbit data and weather reanalysis, not what was observed. They cannot show that any ground event would have changed.
            </p>
            <p>
              <strong>Exposure clock & activities:</strong> The 24-hour radial dial and user-registered activities are designed strictly for personal exposure awareness and schedule review. Activities entered by the user are stored only in the browser (sessionStorage) and are never uploaded, logged, or shared. All overlap calculations are executed locally in your browser session. The system models what <em>CAN</em> observe a location, not what <em>IS</em> observing.
            </p>
            <p>
              <strong>Uncertainty:</strong> TLE drift increases over time (modeled at ~2.0 km/day drift). Badges (<em>Computed</em>, <em>Estimated</em>, <em>Unverified</em>) convey source pedigree, not statistical confidence bounds.
            </p>
            <button className="primary-button" onClick={() => setAboutOpen(false)}>Understood</button>
          </section>
        </div>
      )}
    </main>
  );
}
