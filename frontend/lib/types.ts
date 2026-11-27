export type ScenarioSummary = {
  id: string;
  name: string;
  description: string;
  category: string;
  duration_seconds: number;
  step_seconds: number;
  entity_count: number;
  fictional: boolean;
};

export type Position = {
  lat: number;
  lon: number;
  altitude_m: number;
};

export type ScenarioEntity = {
  id: string;
  entity_type: string;
  name: string;
  position: Position;
  status: string;
};

export type Scenario = {
  id: string;
  name: string;
  description: string;
  category: string;
  duration_seconds: number;
  step_seconds: number;
  environment: {
    name: string;
    description: string;
    min_lat: number;
    max_lat: number;
    min_lon: number;
    max_lon: number;
  };
  entities: ScenarioEntity[];
  metadata: {
    fictional: boolean;
    assumptions: string[];
    notes: string;
  };
};

export type EntityState = {
  id: string;
  entity_type: string;
  name: string;
  position: Position;
  heading_deg: number;
  speed_mps: number;
  status: "active" | "idle" | "standby" | "constrained";
  metadata: Record<string, string | number | boolean>;
};

export type StateSnapshot = {
  time_s: number;
  entities: EntityState[];
};

export type SimulationEvent = {
  time_s: number;
  event_type: "boundary_contact" | "proximity";
  entity_ids: string[];
  message: string;
};

export type EntityMetrics = {
  entity_id: string;
  distance_m: number;
  displacement_m: number;
  average_speed_mps: number;
  moving: boolean;
};

export type SimulationMetrics = {
  step_count: number;
  snapshot_count: number;
  entity_count: number;
  event_count: number;
  total_distance_m: number;
  mean_speed_mps: number;
  activity_ratio: number;
  spatial_spread_m: number;
  uncertainty_index: number;
  coverage_ratio: number;
  confidence: number;
  time_to_first_event_s: number | null;
  entities: EntityMetrics[];
};

export type SimulationResult = {
  schema_version: string;
  simulation_id: string;
  scenario_id: string;
  configuration: {
    scenario_id: string;
    duration_seconds: number;
    step_seconds: number;
    seed: number;
    step_count: number;
  };
  clock_start_s: number;
  clock_end_s: number;
  execution: {
    status: "completed";
  };
  snapshots: StateSnapshot[];
  events: SimulationEvent[];
  metrics: SimulationMetrics;
  metadata: {
    fictional: boolean;
    scenario_name: string;
    notes: string;
  };
};

export type RunOptions = {
  scenarioId: string;
  durationSeconds: number;
  stepSeconds: number;
  seed: number;
};

export type Briefing = {
  executive_summary: string;
  key_observations: string[];
  patterns: string[];
  entity_observations: string[];
  event_summary: string;
  metric_interpretation: string[];
  anomalies: string[];
  limitations: string[];
  confidence_interpretation: string;
  key_considerations: string[];
  further_investigation: string[];
};

export type QuestionAnswer = { answer: string; grounded: boolean };

export type ChhayaWindow = {
  satellite: string;
  sensor: string;
  start_utc: string;
  end_utc: string;
  uncertainty_s: number;
  risk: "HIGH" | "MEDIUM" | "LOW" | "EMISSION";
  reason_code: string;
  advisory: { label: string; text: string; note: string };
  pass_confidence: "Computed" | "Estimated" | "Unverified";
  spec_confidence: "Computed" | "Estimated" | "Unverified";
  source: string | null;
};

export type ChhayaExposure = {
  site: { lat: number; lon: number };
  hours: number;
  emitting: boolean;
  generated_utc: string;
  exposure_score: number;
  quiet_hours?: number;
  next_quiet_window: { start_utc: string; end_utc: string } | null;
  next_high_exposure_utc: string | null;
  windows: ChhayaWindow[];
  impact?: ChhayaImpact;
  freshness: {
    tles: { satellite: string; tle_age_days: number; source: string }[];
    cloud_source: string;
  };
  skipped: string[];
  disclaimer: string;
};

export type ChhayaImpact = {
  hours_analysed: number;
  optical_passes: number;
  optical_usable_under_forecast_cloud: number;
  optical_limited_by_night_or_cloud: number;
  sar_passes: number;
  rf_sensing_passes: number;
  quiet_window_hours: number;
  exposure_score: number;
  note: string;
};

export type ChhayaAskResponse = {
  answer: string;
  intent: string;
  data: Record<string, unknown>;
  disclaimer: string;
  source?: string;
  grounded?: boolean;
};

export type ReportedPattern = {
  title: string;
  status: string;
  note: string;
  items: {
    id: string;
    claim: string;
    sources: { name: string; url: string }[];
    catalog_match: string[];
  }[];
};

export type ChhayaSatellite = {
  satellite: string;
  norad_id: number;
  sensor: string;
  confidence: "Computed" | "Estimated" | "Unverified";
  source: string;
  tle_source: string;
  track: [string, number, number, number][];
};

export type ChhayaPositions = {
  generated_utc: string;
  hours: number;
  step_s: number;
  satellites: ChhayaSatellite[];
  skipped: string[];
};

export type ChhayaBriefCheck = {
  brief: string;
  grounded: boolean;
  fallback?: boolean;
  unsupported_numbers?: number[];
};

export type ChhayaBriefResponse = {
  brief: string;
  source: "llm" | "template";
  grounded: boolean;
  fallback_reason: string | null;
  attempts: number;
  unsupported_numbers: number[];
  model: string | null;
};
