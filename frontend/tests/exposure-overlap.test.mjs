import test from "node:test";
import assert from "node:assert/strict";

import { timeToMinutes, detectRecurringSlots, computeActivityOverlaps } from "../lib/exposure-overlap.ts";

test("timeToMinutes converts HH:MM to total minutes", () => {
  assert.equal(timeToMinutes("00:00"), 0);
  assert.equal(timeToMinutes("01:30"), 90);
  assert.equal(timeToMinutes("09:15"), 555);
  assert.equal(timeToMinutes("23:59"), 1439);
});

test("detectRecurringSlots identifies satellite passes within +-20m across days", () => {
  const windows = [
    {
      satellite: "Sentinel-1A",
      start_utc: "2026-11-28T05:00:00Z", // Day 1 at 05:00 UTC
      end_utc: "2026-11-28T05:10:00Z",
    },
    {
      satellite: "Sentinel-1A",
      start_utc: "2026-11-29T05:12:00Z", // Day 2 at 05:12 UTC (+12 min difference) -> recurring!
      end_utc: "2026-11-29T05:22:00Z",
    },
    {
      satellite: "Sentinel-2A",
      start_utc: "2026-11-28T05:00:00Z",
      end_utc: "2026-11-28T05:10:00Z",
    },
    {
      satellite: "Sentinel-2A",
      start_utc: "2026-11-29T08:00:00Z", // Day 2 at 08:00 UTC (3 hours diff) -> not recurring
      end_utc: "2026-11-29T08:10:00Z",
    },
  ];

  const recurring = detectRecurringSlots(windows, "UTC");
  assert.equal(recurring.has("2026-11-28T05:00:00Z"), true);
  assert.equal(recurring.has("2026-11-29T05:12:00Z"), true);
  assert.equal(recurring.has("2026-11-29T08:00:00Z"), false);
});

test("computeActivityOverlaps classifies HIGH window as effective overlap", () => {
  const activities = [
    {
      id: "act-1",
      name: "Convoy Movement",
      startTime: "10:00",
      endTime: "11:00",
      days: [0],
      usesRf: false,
      sensitivity: "Normal",
    },
  ];

  // Window inside 10:00 - 11:00 UTC on day 0
  const windows = [
    {
      satellite: "Sentinel-1A",
      sensor: "SAR",
      start_utc: "2026-11-28T10:15:00Z",
      end_utc: "2026-11-28T10:25:00Z",
      uncertainty_s: 60,
      risk: "HIGH",
    },
  ];

  const report = computeActivityOverlaps(activities, windows, 24, "2026-11-28T00:00:00Z", "UTC");
  assert.equal(report.effectiveOverlapsCount, 1);
  assert.equal(report.results[0].status, "Overlaps");
  assert.equal(report.results[0].worstSensor, "SAR");
  assert.equal(report.results[0].daysOverlapped, 1);
  assert.match(report.summary, /1 of 1 activity overlap/);
});

test("computeActivityOverlaps treats RF pass as effective ONLY if activity uses RF", () => {
  const rfWindow = {
    satellite: "Yaogan-30",
    sensor: "RF",
    start_utc: "2026-11-28T14:00:00Z",
    end_utc: "2026-11-28T14:15:00Z",
    uncertainty_s: 0,
    risk: "EMISSION",
  };

  const actSilent = {
    id: "silent",
    name: "Radio-silent patrol",
    startTime: "13:30",
    endTime: "14:30",
    days: [0],
    usesRf: false,
    sensitivity: "Normal",
  };

  const actEmitting = {
    id: "emitting",
    name: "Radar exercise",
    startTime: "13:30",
    endTime: "14:30",
    days: [0],
    usesRf: true,
    sensitivity: "Normal",
  };

  const reportSilent = computeActivityOverlaps([actSilent], [rfWindow], 24, "2026-11-28T00:00:00Z", "UTC");
  assert.equal(reportSilent.results[0].status, "Clear");

  const reportEmitting = computeActivityOverlaps([actEmitting], [rfWindow], 24, "2026-11-28T00:00:00Z", "UTC");
  assert.equal(reportEmitting.results[0].status, "Overlaps");
  assert.equal(reportEmitting.results[0].worstSensor, "RF");
});

test("computeActivityOverlaps prioritizes sensitive activities in sorting", () => {
  const normalAct = {
    id: "norm",
    name: "Routine supply",
    startTime: "08:00",
    endTime: "09:00",
    days: [0],
    usesRf: false,
    sensitivity: "Normal",
  };
  const sensitiveAct = {
    id: "sens",
    name: "VIP Transport",
    startTime: "08:00",
    endTime: "09:00",
    days: [0],
    usesRf: false,
    sensitivity: "Sensitive",
  };

  const win = {
    satellite: "Gaofen-11",
    sensor: "OPTICAL",
    start_utc: "2026-11-28T08:15:00Z",
    end_utc: "2026-11-28T08:25:00Z",
    risk: "HIGH",
    uncertainty_s: 0,
  };

  const report = computeActivityOverlaps([normalAct, sensitiveAct], [win], 24, "2026-11-28T00:00:00Z", "UTC");
  assert.equal(report.results[0].activity.id, "sens");
  assert.equal(report.results[1].activity.id, "norm");
});
