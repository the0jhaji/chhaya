import type { ActivityOverlapResult, ActivityReport, ChhayaWindow, UserActivity } from "./types";

/**
 * Parses "HH:MM" into minutes from start of day (0..1439).
 */
export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Detects windows whose same satellite recurs within +-20 min of the same local time on another day.
 * Returns a Set of start_utc strings identifying recurring windows.
 */
export function detectRecurringSlots(windows: ChhayaWindow[], timezone: "IST" | "UTC" = "IST"): Set<string> {
  const recurring = new Set<string>();

  // Group windows by satellite
  const bySat = new Map<string, { win: ChhayaWindow; localMin: number; dayKey: string }[]>();

  for (const win of windows) {
    const d = new Date(win.start_utc);
    if (!Number.isFinite(d.getTime())) continue;

    // Format local time in requested timezone
    const tzString = timezone === "IST" ? "Asia/Kolkata" : "UTC";
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tzString,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).formatToParts(d);

    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    const year = parts.find((p) => p.type === "year")?.value ?? "";
    const month = parts.find((p) => p.type === "month")?.value ?? "";
    const day = parts.find((p) => p.type === "day")?.value ?? "";

    const localMin = hour * 60 + minute;
    const dayKey = `${year}-${month}-${day}`;

    if (!bySat.has(win.satellite)) {
      bySat.set(win.satellite, []);
    }
    bySat.get(win.satellite)!.push({ win, localMin, dayKey });
  }

  for (const list of bySat.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const itemA = list[i];
        const itemB = list[j];
        // Must be on different days
        if (itemA.dayKey === itemB.dayKey) continue;

        const diffMin = Math.abs(itemA.localMin - itemB.localMin);
        const circularDiff = Math.min(diffMin, 1440 - diffMin);

        if (circularDiff <= 20) {
          recurring.add(itemA.win.start_utc);
          recurring.add(itemB.win.start_utc);
        }
      }
    }
  }

  return recurring;
}

/**
 * Computes overlap between user-defined activities and modeled satellite windows.
 * Pure in-browser logic; no network, never uploaded.
 */
export function computeActivityOverlaps(
  activities: UserActivity[],
  windows: ChhayaWindow[],
  horizonHours: number = 72,
  generatedUtc: string,
  timezone: "IST" | "UTC" = "IST",
): ActivityReport {
  if (activities.length === 0) {
    return {
      summary: "No user activities defined.",
      totalActivities: 0,
      effectiveOverlapsCount: 0,
      results: [],
    };
  }

  const baseDate = new Date(generatedUtc);
  const totalDays = Math.max(1, Math.min(4, Math.ceil(horizonHours / 24)));
  const tzString = timezone === "IST" ? "Asia/Kolkata" : "UTC";

  // Precompute window interval bounds in ms
  const winIntervals = windows.map((w) => {
    const s = new Date(w.start_utc).getTime() - (w.uncertainty_s || 0) * 1000;
    const e = new Date(w.end_utc).getTime() + (w.uncertainty_s || 0) * 1000;
    return {
      win: w,
      startMs: s,
      endMs: e,
      isEffective: (usesRf: boolean) => {
        if (w.risk === "HIGH" || w.risk === "MEDIUM") return true;
        if ((w.risk === "EMISSION" || w.sensor === "RF") && usesRf) return true;
        return false;
      },
      isLimited: w.risk === "LOW",
    };
  });

  const results: ActivityOverlapResult[] = activities.map((act) => {
    let daysWithEffectiveOverlap = 0;
    let hasLimitedOverlap = false;
    const involvedSats = new Set<string>();
    let worstSensorRank = 0; // 3: SAR, 2: OPTICAL, 1: RF, 0: none
    let totalOverlapWindows = 0;

    // Check each day of the horizon
    for (let dayIdx = 0; dayIdx < totalDays; dayIdx++) {
      // If activity specifies days, check if active on dayIdx
      if (act.days && act.days.length > 0 && !act.days.includes(dayIdx)) {
        continue;
      }

      // Calculate the start and end timestamps of this activity on dayIdx
      const startMinutes = timeToMinutes(act.startTime);
      const endMinutes = timeToMinutes(act.endTime);

      // Construct midnight of dayIdx in given timezone
      // Using offset from baseDate
      const dayOffsetMs = dayIdx * 24 * 3600 * 1000;
      const dayBase = new Date(baseDate.getTime() + dayOffsetMs);

      // Format year, month, day in target timezone
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tzString,
        year: "numeric",
        month: "numeric",
        day: "numeric",
      }).formatToParts(dayBase);

      const y = Number(parts.find((p) => p.type === "year")?.value || "2026");
      const m = Number(parts.find((p) => p.type === "month")?.value || "1");
      const d = Number(parts.find((p) => p.type === "day")?.value || "1");

      // Approximate start / end timestamps in UTC
      // If IST, timezone offset is +5:30 (+330 mins)
      const tzOffsetMinutes = timezone === "IST" ? 330 : 0;

      const actStartUtcMs =
        Date.UTC(y, m - 1, d, 0, 0, 0) + (startMinutes - tzOffsetMinutes) * 60 * 1000;

      let actEndUtcMs: number;
      if (endMinutes >= startMinutes) {
        actEndUtcMs =
          Date.UTC(y, m - 1, d, 0, 0, 0) + (endMinutes - tzOffsetMinutes) * 60 * 1000;
      } else {
        // Crosses midnight: arrives on day d + 1
        actEndUtcMs =
          Date.UTC(y, m - 1, d, 0, 0, 0) +
          (24 * 60 + endMinutes - tzOffsetMinutes) * 60 * 1000;
      }

      let dayHadEffectiveOverlap = false;

      // Test intersection with all windows
      for (const item of winIntervals) {
        if (Math.max(actStartUtcMs, item.startMs) < Math.min(actEndUtcMs, item.endMs)) {
          totalOverlapWindows++;
          involvedSats.add(item.win.satellite);

          if (item.isEffective(act.usesRf)) {
            dayHadEffectiveOverlap = true;
            if (item.win.sensor === "SAR") worstSensorRank = Math.max(worstSensorRank, 3);
            else if (item.win.sensor === "OPTICAL") worstSensorRank = Math.max(worstSensorRank, 2);
            else if (item.win.sensor === "RF") worstSensorRank = Math.max(worstSensorRank, 1);
          } else if (item.isLimited) {
            hasLimitedOverlap = true;
          }
        }
      }

      if (dayHadEffectiveOverlap) {
        daysWithEffectiveOverlap++;
      }
    }

    const sensorLabels: ("SAR" | "OPTICAL" | "RF" | null)[] = [null, "RF", "OPTICAL", "SAR"];
    const worstSensor = sensorLabels[worstSensorRank];

    let status: "Clear" | "Limited" | "Overlaps" = "Clear";
    if (daysWithEffectiveOverlap > 0) {
      status = "Overlaps";
    } else if (hasLimitedOverlap) {
      status = "Limited";
    }

    return {
      activity: act,
      daysAnalyzed: totalDays,
      daysOverlapped: daysWithEffectiveOverlap,
      status,
      worstSensor,
      satellites: Array.from(involvedSats),
      overlappingWindowsCount: totalOverlapWindows,
    };
  });

  // Sort: Sensitive activities with overlaps first, then other overlaps, then clear
  results.sort((a, b) => {
    const aScore = (a.activity.sensitivity === "Sensitive" ? 10 : 0) + (a.status === "Overlaps" ? 5 : a.status === "Limited" ? 1 : 0);
    const bScore = (b.activity.sensitivity === "Sensitive" ? 10 : 0) + (b.status === "Overlaps" ? 5 : b.status === "Limited" ? 1 : 0);
    return bScore - aScore;
  });

  const effectiveCount = results.filter((r) => r.status === "Overlaps").length;
  const summary =
    effectiveCount > 0
      ? `${effectiveCount} of ${activities.length} activit${activities.length === 1 ? "y" : "ies"} overlap an effective window.`
      : `All ${activities.length} activit${activities.length === 1 ? "y" : "ies"} are clear of effective access windows.`;

  return {
    summary,
    totalActivities: activities.length,
    effectiveOverlapsCount: effectiveCount,
    results,
  };
}
