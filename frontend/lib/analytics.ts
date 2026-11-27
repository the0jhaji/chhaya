import type { Position, SimulationResult, StateSnapshot } from "@/lib/types";

const EARTH_RADIUS_M = 6_371_000;

export type TrackPoint = {
  timeS: number;
  speedMps: number;
  distanceM: number;
};

export type EntityTrack = {
  id: string;
  name: string;
  entityType: string;
  points: TrackPoint[];
};

function segmentDistance(from: Position, to: Position): number {
  const phi1 = (from.lat * Math.PI) / 180;
  const phi2 = (to.lat * Math.PI) / 180;
  const dPhi = ((to.lat - from.lat) * Math.PI) / 180;
  const dLambda = ((to.lon - from.lon) * Math.PI) / 180;
  const haversine =
    Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  const ground = 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(haversine), Math.sqrt(Math.max(0, 1 - haversine)));
  return Math.hypot(ground, to.altitude_m - from.altitude_m);
}

export function entityTracks(snapshots: StateSnapshot[]): EntityTrack[] {
  const tracks = new Map<string, EntityTrack & { last: Position }>();
  for (const snapshot of snapshots) {
    for (const entity of snapshot.entities) {
      const existing = tracks.get(entity.id);
      if (!existing) {
        tracks.set(entity.id, {
          id: entity.id,
          name: entity.name,
          entityType: entity.entity_type,
          last: entity.position,
          points: [{ timeS: snapshot.time_s, speedMps: entity.speed_mps, distanceM: 0 }],
        });
        continue;
      }
      const lastPoint = existing.points[existing.points.length - 1];
      existing.points.push({
        timeS: snapshot.time_s,
        speedMps: entity.speed_mps,
        distanceM: lastPoint.distanceM + segmentDistance(existing.last, entity.position),
      });
      existing.last = entity.position;
    }
  }
  return [...tracks.values()].map(({ last: _last, ...track }) => {
    void _last;
    return track;
  });
}

export function activitySeries(snapshots: StateSnapshot[]): { timeS: number; ratio: number }[] {
  return snapshots.map((snapshot) => {
    if (snapshot.entities.length === 0) return { timeS: snapshot.time_s, ratio: 0 };
    const moving = snapshot.entities.filter((entity) => entity.speed_mps > 0.05).length;
    return { timeS: snapshot.time_s, ratio: moving / snapshot.entities.length };
  });
}

export function eventCounts(result: SimulationResult): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const event of result.events) {
    counts.set(event.event_type, (counts.get(event.event_type) ?? 0) + 1);
  }
  return [...counts.entries()].map(([type, count]) => ({ type, count }));
}
