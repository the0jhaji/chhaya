import type {
  Briefing,
  CaseFileEntry,
  ChhayaAskResponse,
  ChhayaBriefCheck,
  ChhayaBriefResponse,
  ChhayaExposure,
  ChhayaPositions,
  ManeuverResponse,
  SindoorReplayResponse,
  QuestionAnswer,
  ReportedPattern,
  RouteReq,
  RouteResponse,
  RunOptions,
  Scenario,
  ScenarioSummary,
  SimulationResult,
  WhatIfResult,
} from "@/lib/types";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function apiBaseUrl(): string {
  return API_BASE_URL;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      detail?: { message?: string } | string | { msg?: string }[];
    };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      const text = body.detail
        .map((item) => item.msg)
        .filter((item): item is string => Boolean(item))
        .join("; ");
      if (text) return text;
    }
    if (body.detail && typeof body.detail === "object" && "message" in body.detail && body.detail.message) {
      return body.detail.message;
    }
  } catch {
    return `Request failed (${response.status})`;
  }
  return `Request failed (${response.status})`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "Backend unavailable. Start the API on port 8000 and try again.");
  }

  if (!response.ok) {
    throw new ApiError(response.status, await errorMessage(response));
  }
  return (await response.json()) as T;
}

export function getHealth() {
  return request<{ status: string; service: string }>("/health");
}

export function listScenarios() {
  return request<ScenarioSummary[]>("/api/scenarios");
}

export function getScenario(scenarioId: string) {
  return request<Scenario>(`/api/scenarios/${encodeURIComponent(scenarioId)}`);
}

export async function runAndLoadSimulation(options: RunOptions): Promise<SimulationResult> {
  const created = await request<SimulationResult>("/api/simulation/run", {
    method: "POST",
    body: JSON.stringify({
      scenario_id: options.scenarioId,
      duration_seconds: options.durationSeconds,
      step_seconds: options.stepSeconds,
      seed: options.seed,
    }),
  });
  return request<SimulationResult>(`/api/simulation/${encodeURIComponent(created.simulation_id)}`);
}

export function generateBriefing(simulationId: string) {
  return request<Briefing>(`/api/advisory/${encodeURIComponent(simulationId)}/briefing`, { method: "POST" });
}

export function askSimulationQuestion(simulationId: string, question: string) {
  return request<QuestionAnswer>(`/api/advisory/${encodeURIComponent(simulationId)}/question`, {
    method: "POST", body: JSON.stringify({ question }),
  });
}

export function analyzeDemoSite(
  site: { lat: number; lon: number },
  hours: number,
  emitting: boolean,
  signal?: AbortSignal,
  asOf?: string | null,
) {
  return request<ChhayaExposure>("/chhaya/exposure", {
    method: "POST",
    body: JSON.stringify({
      lat: site.lat,
      lon: site.lon,
      hours,
      emitting,
      as_of: asOf || undefined,
    }),
    signal,
  });
}

export function getChhayaPositions(hours: number, stepSeconds = 300, signal?: AbortSignal, asOf?: string | null) {
  const query = new URLSearchParams({ hours: String(hours), step_s: String(stepSeconds) });
  if (asOf) query.set("as_of", asOf);
  return request<ChhayaPositions>(`/chhaya/positions?${query.toString()}`, { signal });
}

export function checkChhayaBrief(result: ChhayaExposure, signal?: AbortSignal) {
  return request<ChhayaBriefCheck>("/chhaya/brief-check", {
    method: "POST",
    body: JSON.stringify({ result }),
    signal,
  });
}

export function generateChhayaBrief(result: ChhayaExposure, signal?: AbortSignal) {
  return request<ChhayaBriefResponse>("/chhaya/brief", {
    method: "POST",
    body: JSON.stringify({ result }),
    signal,
  });
}

export function askChhaya(question: string, result: ChhayaExposure, signal?: AbortSignal) {
  return request<ChhayaAskResponse>("/chhaya/ask", {
    method: "POST",
    body: JSON.stringify({ question, result }),
    signal,
  });
}

export function getReportedPattern(signal?: AbortSignal) {
  return request<ReportedPattern>("/chhaya/reported-pattern", { signal });
}

export function planRouteExposure(req: RouteReq, signal?: AbortSignal) {
  return request<RouteResponse>("/chhaya/route", {
    method: "POST",
    body: JSON.stringify(req),
    signal,
  });
}


export function getCaseFiles(signal?: AbortSignal) {
  return request<CaseFileEntry[]>("/chhaya/case-files", { signal });
}

export function getManeuvers(signal?: AbortSignal) {
  return request<ManeuverResponse>("/chhaya/maneuvers", { signal });
}

export function replaySindoor(asOf = "2025-05-06T00:00:00Z", signal?: AbortSignal) {
  const query = new URLSearchParams({ as_of: asOf });
  return request<SindoorReplayResponse>(`/chhaya/replay/sindoor?${query.toString()}`, { signal });
}


export async function simulateWhatIf(
  payload: {
    lat: number;
    lon: number;
    hours: number;
    emitting: boolean;
    satellite: string;
    delta_a_km: number;
    reach_km?: number | null;
    maneuver_at_hours?: number;
  },
  signal?: AbortSignal
): Promise<WhatIfResult> {
  return request<WhatIfResult>("/chhaya/whatif", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}
