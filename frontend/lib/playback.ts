import type { SimulationEvent, StateSnapshot } from "@/lib/types";

export function snapshotAt(snapshots: StateSnapshot[], timeS: number): StateSnapshot | null {
  if (snapshots.length === 0) return null;
  let current = snapshots[0];
  for (const snapshot of snapshots) {
    if (snapshot.time_s <= timeS + 1e-6) current = snapshot;
    else break;
  }
  return current;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remain = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(remain).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function eventLocation(
  event: SimulationEvent,
  snapshots: StateSnapshot[],
): { lat: number; lon: number; altitude_m: number } | null {
  const frame = snapshotAt(snapshots, event.time_s);
  if (!frame) return null;
  const involved = frame.entities.filter((entity) => event.entity_ids.includes(entity.id));
  if (involved.length === 0) return null;
  const lat = involved.reduce((sum, entity) => sum + entity.position.lat, 0) / involved.length;
  const lon = involved.reduce((sum, entity) => sum + entity.position.lon, 0) / involved.length;
  const altitude_m = involved.reduce((sum, entity) => sum + entity.position.altitude_m, 0) / involved.length;
  return { lat, lon, altitude_m };
}

export const PLAYBACK_SPEEDS = [1, 10, 30, 60, 120] as const;
