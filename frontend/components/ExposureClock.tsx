"use client";

import type { ActivityReport, ChhayaWindow, UserActivity, WhatIfResult } from "@/lib/types";
import { useCallback, useMemo, useState } from "react";
import { formatTimeShort, type TimezoneMode } from "@/lib/chhaya-demo";
import { computeActivityOverlaps, detectRecurringSlots } from "@/lib/exposure-overlap";

type Props = {
  windows: ChhayaWindow[];
  horizonHours: number;
  generatedUtc: string;
  nowMs: number;
  timezone: TimezoneMode;
  selectedWindow: ChhayaWindow | null;
  onSelectWindow: (win: ChhayaWindow) => void;
  activities: UserActivity[];
  onOpenActivityDrawer: () => void;
  onOpenWhyPanel: () => void;
  whatIfResult?: WhatIfResult | null;
  onResetWhatIf?: () => void;
};

const riskColor: Record<string, string> = {
  HIGH: "#d36b4f",
  MEDIUM: "#e8ad4a",
  EMISSION: "#b49bd2",
  LOW: "#79b8cc",
};

const activityColors = ["#00e5ff", "#ff4081", "#76ff03", "#ffd600", "#e040fb", "#ff6e40", "#69f0ae", "#40c4ff"];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180.0;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, rIn: number, rOut: number, startAngle: number, endAngle: number) {
  let sweep = endAngle - startAngle;
  if (sweep < 0) sweep += 360;
  if (sweep >= 359.9) sweep = 359.9;

  const actualEnd = startAngle + sweep;
  const p1 = polarToCartesian(cx, cy, rOut, startAngle);
  const p2 = polarToCartesian(cx, cy, rOut, actualEnd);
  const p3 = polarToCartesian(cx, cy, rIn, actualEnd);
  const p4 = polarToCartesian(cx, cy, rIn, startAngle);

  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export default function ExposureClock({
  windows,
  horizonHours,
  generatedUtc,
  nowMs,
  timezone,
  selectedWindow,
  onSelectWindow,
  activities,
  onOpenActivityDrawer,
  onOpenWhyPanel,
  whatIfResult,
  onResetWhatIf,
}: Props) {
  const [hoveredWindow, setHoveredWindow] = useState<{
    win: ChhayaWindow;
    x: number;
    y: number;
    isRecurring: boolean;
  } | null>(null);

  // Identify recurring satellite passes
  const recurringSlots = useMemo(() => {
    return detectRecurringSlots(windows, timezone);
  }, [windows, timezone]);

  // Compute activities overlap report
  const activityReport: ActivityReport = useMemo(() => {
    return computeActivityOverlaps(activities, windows, horizonHours, generatedUtc, timezone);
  }, [activities, windows, horizonHours, generatedUtc, timezone]);

  const numDays = Math.max(1, Math.min(4, Math.ceil(horizonHours / 24)));
  const baseTimeMs = new Date(generatedUtc).getTime();

  // Dial geometry - diameter >= 440px
  const size = 520;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 225; // 450px diameter >= 440px
  const innerR = 75;
  const ringWidth = (outerR - innerR) / (numDays + 0.8);

  // Time conversion helper for requested timezone
  const getLocalHourMin = useCallback((date: Date) => {
    const tzString = timezone === "IST" ? "Asia/Kolkata" : "UTC";
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tzString,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return { hour, minute, totalMin: hour * 60 + minute };
  }, [timezone]);

  // Convert local minutes to angle (-90deg is 00:00 / top)
  const minToAngle = (min: number) => {
    return (min / 1440) * 360 - 90;
  };

  // Now hand angle
  const nowLocal = getLocalHourMin(new Date(nowMs));
  const nowAngle = minToAngle(nowLocal.totalMin);
  const nowCart = polarToCartesian(cx, cy, outerR + 10, nowAngle);

  // Group windows by day index in horizon
  const displayWindows = useMemo(() => {
    if (!whatIfResult) return windows.map((w) => ({ ...w, isBaselineOutline: false }));
    const targetSat = whatIfResult.scenario.satellite;
    const items: (ChhayaWindow & { isBaselineOutline?: boolean })[] = [];

    // Baseline windows of target satellite as outlines
    const baseTargetWins = whatIfResult.baseline.windows.filter((w) => w.satellite === targetSat);
    for (const bw of baseTargetWins) {
      items.push({ ...bw, isBaselineOutline: true });
    }
    // Scenario windows of target satellite as filled
    const scenTargetWins = whatIfResult.scenario.target_windows || [];
    for (const sw of scenTargetWins) {
      items.push({ ...sw, isBaselineOutline: false });
    }
    // Unaffected satellites
    const otherWins = windows.filter((w) => w.satellite !== targetSat);
    for (const ow of otherWins) {
      items.push({ ...ow, isBaselineOutline: false });
    }
    return items;
  }, [windows, whatIfResult]);

  const windowArcs = useMemo(() => {
    return displayWindows.map((w) => {
      const sDate = new Date(w.start_utc);
      const eDate = new Date(w.end_utc);
      const sMs = sDate.getTime();
      const dayIdx = Math.max(0, Math.min(numDays - 1, Math.floor((sMs - baseTimeMs) / (24 * 3600 * 1000))));

      const rIn = innerR + dayIdx * ringWidth + 2;
      const rOut = rIn + ringWidth - 3;

      const sLocal = getLocalHourMin(sDate);
      const eLocal = getLocalHourMin(eDate);

      const sAngle = minToAngle(sLocal.totalMin);
      let eAngle = minToAngle(eLocal.totalMin);
      if (eAngle < sAngle) eAngle += 360;
      if (eAngle - sAngle < 2.5) eAngle = sAngle + 2.5; // Minimum clickable width

      // Uncertainty margin angles
      const uncSec = w.uncertainty_s || 0;
      const uncMin = uncSec / 60;
      const uncDeg = (uncMin / 1440) * 360;

      const uncStart = sAngle - uncDeg;
      const uncEnd = eAngle + uncDeg;

      const isRecurring = recurringSlots.has(w.start_utc);
      const isSelected = selectedWindow?.start_utc === w.start_utc;

      return {
        win: w,
        dayIdx,
        rIn,
        rOut,
        sAngle,
        eAngle,
        uncStart,
        uncEnd,
        isRecurring,
        isSelected,
        isBaselineOutline: Boolean(w.isBaselineOutline),
        midAngle: (sAngle + eAngle) / 2,
      };
    });
  }, [displayWindows, numDays, baseTimeMs, innerR, ringWidth, recurringSlots, selectedWindow, getLocalHourMin]);

  // Activity wedges on outer perimeter ring
  const activityWedges = useMemo(() => {
    const actRIn = outerR + 6;
    const actROut = outerR + 18;

    return activities.map((act, idx) => {
      const [sh, sm] = act.startTime.split(":").map(Number);
      const [eh, em] = act.endTime.split(":").map(Number);
      const sMin = sh * 60 + sm;
      const eMin = eh * 60 + em;

      const sAngle = minToAngle(sMin);
      let eAngle = minToAngle(eMin);
      if (eAngle <= sAngle) eAngle += 360;
      if (eAngle - sAngle < 4.0) eAngle = sAngle + 4.0;

      const color = act.color || activityColors[idx % activityColors.length];

      return {
        act,
        rIn: actRIn,
        rOut: actROut,
        sAngle,
        eAngle,
        color,
      };
    });
  }, [activities, outerR]);

  return (
    <div className="exposure-clock-horizontal-layout">
      {/* Column 1: Centered 440px+ Radial Dial */}
      <div className="clock-dial-column">
        {whatIfResult && (
          <div className="whatif-clock-banner">
            <span className="hypothetical-badge">Hypothetical</span>
            <span>
              Score: <strong>{whatIfResult.baseline.exposure_score.toFixed(3)} → {whatIfResult.scenario.exposure_score.toFixed(3)} ({whatIfResult.diff.score_delta > 0 ? `+${whatIfResult.diff.score_delta.toFixed(3)}` : whatIfResult.diff.score_delta.toFixed(3)})</strong>
            </span>
            <span>
              Quiet: <strong>{whatIfResult.baseline.quiet_hours}h → {whatIfResult.scenario.quiet_hours}h ({whatIfResult.diff.quiet_hours_delta > 0 ? `+${whatIfResult.diff.quiet_hours_delta}` : whatIfResult.diff.quiet_hours_delta}h)</strong>
            </span>
            {onResetWhatIf && (
              <button type="button" className="whatif-reset-pill" onClick={onResetWhatIf}>
                ↺ Reset
              </button>
            )}
          </div>
        )}
        <div className="dial-wrapper-centered">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="clock-dial-svg"
            onMouseLeave={() => setHoveredWindow(null)}
            aria-label="24-hour radial exposure clock"
          >
            {/* Day background tracks */}
            {Array.from({ length: numDays }).map((_, dIdx) => {
              const rIn = innerR + dIdx * ringWidth + 2;
              const rOut = rIn + ringWidth - 3;
              const rMid = (rIn + rOut) / 2;
              return (
                <g key={`day-track-${dIdx}`}>
                  <circle cx={cx} cy={cy} r={rMid} stroke="#1b2836" strokeWidth={rOut - rIn} fill="none" opacity={0.65} />
                  <text x={cx} y={cy - rMid + 4} textAnchor="middle" className="day-ring-label" style={{ fontSize: 11, fill: "#72889c", fontFamily: "Consolas, monospace" }}>
                    Day {dIdx + 1}
                  </text>
                </g>
              );
            })}

            {/* Hour markers (00:00, 06:00, 12:00, 18:00) */}
            {[0, 6, 12, 18].map((hr) => {
              const angle = minToAngle(hr * 60);
              const pInner = polarToCartesian(cx, cy, innerR - 8, angle);
              const pOuter = polarToCartesian(cx, cy, outerR + 4, angle);
              const pText = polarToCartesian(cx, cy, innerR - 22, angle);
              return (
                <g key={`hour-${hr}`}>
                  <line
                    x1={pInner.x}
                    y1={pInner.y}
                    x2={pOuter.x}
                    y2={pOuter.y}
                    stroke="#27384a"
                    strokeWidth={1.5}
                    strokeDasharray="3,3"
                  />
                  <text x={pText.x} y={pText.y + 4} textAnchor="middle" className="dial-hour-text" style={{ fontSize: 13, fill: "#9cb0bf", fontFamily: "Consolas, monospace", fontWeight: 600 }}>
                    {hr === 0 ? "00:00" : hr === 6 ? "06:00" : hr === 12 ? "12:00" : "18:00"}
                  </text>
                </g>
              );
            })}

            {/* Window uncertainty bands */}
            {windowArcs.map((arc, i) => (
              <path
                key={`unc-${i}`}
                d={describeArc(cx, cy, arc.rIn - 1, arc.rOut + 1, arc.uncStart, arc.uncEnd)}
                fill={riskColor[arc.win.risk] || "#70b58b"}
                opacity={0.18}
              />
            ))}

            {/* Window arcs */}
            {windowArcs.map((arc, i) => {
              const color = riskColor[arc.win.risk] || "#70b58b";
              const isOutline = arc.isBaselineOutline;
              return (
                <g key={`win-arc-${i}`}>
                  <path
                    d={describeArc(cx, cy, arc.rIn, arc.rOut, arc.sAngle, arc.eAngle)}
                    fill={isOutline ? "none" : color}
                    stroke={isOutline ? color : (arc.isSelected ? "#00e5ff" : "#070c12")}
                    strokeWidth={isOutline ? 2.5 : (arc.isSelected ? 2.5 : 1.0)}
                    strokeDasharray={isOutline ? "4,3" : undefined}
                    className={`clock-arc-path ${isOutline ? "arc-outline" : ""}`}
                    onClick={() => {
                      onSelectWindow(arc.win);
                      onOpenWhyPanel();
                    }}
                    onMouseEnter={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setHoveredWindow({
                        win: arc.win,
                        x: rect.left + rect.width / 2,
                        y: rect.top,
                        isRecurring: arc.isRecurring,
                      });
                    }}
                  />

                  {/* Recurring slot badge */}
                  {arc.isRecurring && (
                    <circle
                      cx={polarToCartesian(cx, cy, (arc.rIn + arc.rOut) / 2, arc.midAngle).x}
                      cy={polarToCartesian(cx, cy, (arc.rIn + arc.rOut) / 2, arc.midAngle).y}
                      r={3}
                      fill="#ffffff"
                      stroke="#000000"
                      strokeWidth={1}
                    />
                  )}
                </g>
              );
            })}

            {/* User Activity wedges on outer ring */}
            {activityWedges.map((w, idx) => (
              <path
                key={`act-wedge-${idx}`}
                d={describeArc(cx, cy, w.rIn, w.rOut, w.sAngle, w.eAngle)}
                fill="none"
                stroke={w.color}
                strokeWidth={2.5}
                strokeDasharray="5,3"
                className="activity-wedge-path"
              />
            ))}

            {/* Center Hub */}
            <circle cx={cx} cy={cy} r={innerR - 26} fill="#0d141c" stroke="#223142" strokeWidth={2} />
            <text x={cx} y={cy - 6} textAnchor="middle" className="dial-center-title" style={{ fontSize: 16, fontWeight: "bold", fill: "#f0f6fc", fontFamily: "Consolas, monospace" }}>
              {timezone}
            </text>
            <text x={cx} y={cy + 12} textAnchor="middle" className="dial-center-sub" style={{ fontSize: 11, fill: "#00e5ff", letterSpacing: ".1em", fontFamily: "Consolas, monospace" }}>
              24h DIAL
            </text>

            {/* Moving "Now" Hand */}
            <line
              x1={cx}
              y1={cy}
              x2={nowCart.x}
              y2={nowCart.y}
              stroke="#00e5ff"
              strokeWidth={2.4}
              className="now-hand-line"
            />
            <circle cx={nowCart.x} cy={nowCart.y} r={4.5} fill="#00e5ff" stroke="#080b10" strokeWidth={1} />
          </svg>
        </div>
      </div>

      {/* Column 2: Legend & User Activities Beside the Dial */}
      <div className="clock-beside-column">
        {/* Dial Legend Card */}
        <div className="clock-beside-legend">
          <h4>Radial Dial Legend</h4>
          <div className="clock-legend-grid">
            <span><i style={{ background: riskColor.HIGH }} />HIGH (Critical exposure)</span>
            <span><i style={{ background: riskColor.MEDIUM }} />MEDIUM (Intermediate pass)</span>
            <span><i style={{ background: riskColor.EMISSION }} />EMISSION (RF detection)</span>
            <span><i style={{ background: riskColor.LOW }} />LOW (Night / cloud obscured)</span>
            <span><span className="dot-icon" />Recurring SSO pass (±20m)</span>
            <span><span className="band-icon" />Uncertainty margin band</span>
            <span><span className="activity-icon" />Planned activity wedge</span>
            <span><span className="now-dot-icon" />Real-time &quot;Now&quot; hand</span>
          </div>
        </div>

        {/* User Activities Overlap Report Section */}
        <section className="activity-report-section" aria-label="User activities exposure overlap report">
          <div className="activity-report-header">
            <div>
              <small>USER ACTIVITIES EXPOSURE AWARENESS</small>
              <h3>{activityReport.summary}</h3>
            </div>
            <button className="primary-button small-btn" onClick={onOpenActivityDrawer}>
              + Manage activities ({activities.length}/8)
            </button>
          </div>

          {activities.length === 0 ? (
            <p className="empty-activity-note">
              No activities registered. Click &quot;Manage activities&quot; to test your planned schedules against modeled access windows.
              All user data remains strictly in your browser session.
            </p>
          ) : (
            <div className="activity-cards-grid">
              {activityReport.results.map((res) => (
                <article
                  key={res.activity.id}
                  className={`activity-card ${res.status === "Overlaps" ? "activity-overlaps" : res.status === "Limited" ? "activity-limited" : "activity-clear"}`}
                >
                  <div className="activity-card-top">
                    <div>
                      <strong>{res.activity.name}</strong>
                      <span className="activity-time-pill">
                        {res.activity.startTime} - {res.activity.endTime} {timezone}
                      </span>
                    </div>
                    <span
                      className={`status-chip status-${res.status.toLowerCase()}`}
                    >
                      {res.status}
                    </span>
                  </div>

                  <div className="activity-card-meta">
                    <span>Days: {res.daysOverlapped} of {res.daysAnalyzed} days</span>
                    {res.worstSensor && <span>Worst sensor: <strong>{res.worstSensor}</strong></span>}
                    {res.satellites.length > 0 && <span>Sats: {res.satellites.slice(0, 2).join(", ")}{res.satellites.length > 2 ? ` +${res.satellites.length - 2}` : ""}</span>}
                  </div>

                  <div className="activity-tags">
                    <span className={`tag-chip ${res.activity.sensitivity === "Sensitive" ? "tag-sensitive" : "tag-normal"}`}>
                      {res.activity.sensitivity}
                    </span>
                    {res.activity.usesRf && <span className="tag-chip tag-rf">RF Emitting</span>}
                  </div>
                </article>
              ))}
            </div>
          )}

          <p className="activity-advisory-note">
            Advisory awareness only. Does not suggest moving or altering activities. Activities are stored locally in your browser session.
          </p>
        </section>
      </div>

      {/* Hover Tooltip Portal / Popup */}
      {hoveredWindow && (
        <div className="clock-tooltip" role="tooltip">
          <div className="tooltip-head">
            <strong>{hoveredWindow.win.satellite}</strong>
            <span
              className="tooltip-risk-badge"
              style={{ background: riskColor[hoveredWindow.win.risk] || "#70b58b" }}
            >
              {hoveredWindow.win.risk}
            </span>
          </div>
          <p className="tooltip-sensor">
            Sensor: <strong>{hoveredWindow.win.sensor}</strong> ({hoveredWindow.win.advisory?.label})
          </p>
          <div className="tooltip-times">
            <span>UTC: {formatTimeShort(hoveredWindow.win.start_utc, "UTC")} - {formatTimeShort(hoveredWindow.win.end_utc, "UTC")}</span>
            <span>IST: {formatTimeShort(hoveredWindow.win.start_utc, "IST")} - {formatTimeShort(hoveredWindow.win.end_utc, "IST")}</span>
          </div>
          {hoveredWindow.win.peak_elevation_deg !== undefined && (
            <small>Peak el: {hoveredWindow.win.peak_elevation_deg}° · Margin: ±{hoveredWindow.win.uncertainty_s}s</small>
          )}
          {hoveredWindow.isRecurring && (
            <div className="tooltip-recurring">★ Recurring daily orbital pass (within ±20m)</div>
          )}
          <div className="tooltip-hint">Click arc to inspect explainability rating</div>
        </div>
      )}
    </div>
  );
}
