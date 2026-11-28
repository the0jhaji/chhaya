export type DemoSite = { id: string; name: string; lat: number; lon: number; note: string };

// Indian civilian cities as primary reference locations
export const DEMO_SITES: DemoSite[] = [
  { id: "delhi", name: "Delhi", lat: 28.6139, lon: 77.2090, note: "National Capital Region · North India" },
  { id: "mumbai", name: "Mumbai", lat: 19.0760, lon: 72.8777, note: "Maharashtra · Western Coast" },
  { id: "kolkata", name: "Kolkata", lat: 22.5726, lon: 88.3639, note: "West Bengal · Eastern India" },
  { id: "chennai", name: "Chennai", lat: 13.0827, lon: 80.2707, note: "Tamil Nadu · Coromandel Coast" },
  { id: "bengaluru", name: "Bengaluru", lat: 12.9716, lon: 77.5946, note: "Karnataka · Southern Plateau" },
  { id: "jamnagar", name: "Jamnagar", lat: 22.4707, lon: 70.0577, note: "Gujarat · Gulf of Kutch" },
  { id: "kochi", name: "Kochi", lat: 9.9312, lon: 76.2673, note: "Kerala · Malabar Coast" },
  { id: "guwahati", name: "Guwahati", lat: 26.1445, lon: 91.7362, note: "Assam · Northeast India" },
];

// Fictional ocean coordinates used only for offline synthetic simulation
export const OFFLINE_DEMO_SITES: DemoSite[] = [
  { id: "vela-demo", name: "Vela ocean demo", lat: -12.2, lon: 151.3, note: "Fictional location · Pacific Ocean" },
  { id: "lumen-demo", name: "Lumen ocean demo", lat: 21.5, lon: -18.3, note: "Fictional location · Atlantic Ocean" },
  { id: "pelagic-demo", name: "Pelagic ocean demo", lat: -34.0, lon: 42.0, note: "Fictional location · Indian Ocean" },
];

export type PresetRoute = {
  id: string;
  name: string;
  description: string;
  waypoints: { lat: number; lon: number; name?: string }[];
};

export const PRESET_ROUTES: PresetRoute[] = [
  {
    id: "delhi-jaipur",
    name: "Delhi → Jaipur",
    description: "National Highway 48 · ~260 km",
    waypoints: [
      { lat: 28.6139, lon: 77.2090, name: "Delhi" },
      { lat: 26.9124, lon: 75.7873, name: "Jaipur" },
    ],
  },
  {
    id: "mumbai-pune",
    name: "Mumbai → Pune",
    description: "Mumbai-Pune Expressway · ~150 km",
    waypoints: [
      { lat: 19.0760, lon: 72.8777, name: "Mumbai" },
      { lat: 18.5204, lon: 73.8567, name: "Pune" },
    ],
  },
  {
    id: "chennai-bengaluru",
    name: "Chennai → Bengaluru",
    description: "NH48 / Coromandel to Deccan · ~340 km",
    waypoints: [
      { lat: 13.0827, lon: 80.2707, name: "Chennai" },
      { lat: 12.9716, lon: 77.5946, name: "Bengaluru" },
    ],
  },
  {
    id: "kolkata-durgapur",
    name: "Kolkata → Durgapur",
    description: "NH19 / Grand Trunk Road · ~170 km",
    waypoints: [
      { lat: 22.5726, lon: 88.3639, name: "Kolkata" },
      { lat: 23.5204, lon: 87.3119, name: "Durgapur" },
    ],
  },
  {
    id: "guwahati-shillong",
    name: "Guwahati → Shillong",
    description: "GS Road / Brahmaputra to Khasi Hills · ~100 km",
    waypoints: [
      { lat: 26.1445, lon: 91.7362, name: "Guwahati" },
      { lat: 25.5788, lon: 91.8933, name: "Shillong" },
    ],
  },
];

export type TimezoneMode = "IST" | "UTC";

export function countdown(target: string | null | undefined, nowMs: number): string {
  if (!target) return "Unavailable";
  const delta = new Date(target).getTime() - nowMs;
  if (!Number.isFinite(delta)) return "Unavailable";
  if (delta <= 0) return "Pass underway";
  const seconds = Math.floor(delta / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remain = seconds % 60;
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${remain}s`;
}

export function formatTimeLabel(value: string | number, tz: TimezoneMode = "IST"): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  
  if (tz === "UTC") {
    return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
  
  // Format in IST (Asia/Kolkata, UTC+5:30)
  const options: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  const parts = new Intl.DateTimeFormat("en-IN", options).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")} ${get("hour")}:${get("minute")} IST`;
}

export function formatTimeShort(value: string | number, tz: TimezoneMode = "IST"): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  if (tz === "UTC") {
    return `${date.toISOString().slice(11, 16)} UTC`;
  }
  const options: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  return `${new Intl.DateTimeFormat("en-IN", options).format(date)} IST`;
}

export function formatTimeBare(value: string | number, tz: TimezoneMode = "IST"): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  if (tz === "UTC") {
    return date.toISOString().slice(11, 16);
  }
  const options: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  return new Intl.DateTimeFormat("en-IN", options).format(date);
}

export function utcLabel(value: string | number): string {
  return formatTimeLabel(value, "UTC");
}
