export type DemoSite = { id: string; name: string; lat: number; lon: number; note: string };

// Fixed fictional locations used only to demonstrate the visualization.
export const DEMO_SITES: DemoSite[] = [
  { id: "vela-demo", name: "Vela ocean demo", lat: -12.2, lon: 151.3, note: "Fictional location · Pacific Ocean" },
  { id: "lumen-demo", name: "Lumen ocean demo", lat: 21.5, lon: -18.3, note: "Fictional location · Atlantic Ocean" },
  { id: "pelagic-demo", name: "Pelagic ocean demo", lat: -34.0, lon: 42.0, note: "Fictional location · Indian Ocean" },
  { id: "sydney-civilian-demo", name: "Sydney city demo", lat: -33.8688, lon: 151.2093, note: "Civilian city reference · Australia" },
  { id: "oslo-civilian-demo", name: "Oslo city demo", lat: 59.9139, lon: 10.7522, note: "Civilian city reference · Norway" },
  { id: "reykjavik-civilian-demo", name: "Reykjavík city demo", lat: 64.1466, lon: -21.9426, note: "Civilian city reference · Iceland" },
];

export function countdown(target: string | null | undefined, nowMs: number): string {
  if (!target) return "Unavailable";
  const delta = new Date(target).getTime() - nowMs;
  if (!Number.isFinite(delta)) return "Unavailable";
  if (delta <= 0) return "Now / passed";
  const seconds = Math.floor(delta / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remain = seconds % 60;
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${remain}s`;
}

export function utcLabel(value: string | number): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isFinite(date.getTime()) ? `${date.toISOString().slice(0, 16).replace("T", " ")} UTC` : "Time unavailable";
}
