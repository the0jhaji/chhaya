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

export type Counterfactual = {
  condition: string;
  becomes: string;
};

export type ChhayaWindow = {
  satellite: string;
  sensor: string;
  start_utc: string;
  end_utc: string;
  peak_utc?: string;
  peak_elevation_deg?: number;
  duration_s?: number;
  sun_alt_deg?: number;
  cloud_pct?: number | null;
  min_elevation_deg?: number;
  slant_range_km?: number;
  ground_distance_km?: number;
  reach_km?: number;
  reach_basis?: string;
  reach_source?: string;
  reach_confidence?: "Published" | "Estimated" | "Unverified";
  reach_min_km?: number;
  reach_max_km?: number;
  gsd_eff_m?: number | null;
  rule_text?: string;
  rule_inputs?: Record<string, unknown>;
  would_change_if?: Counterfactual[];
  uncertainty_s: number;
  risk: "HIGH" | "MEDIUM" | "LOW" | "EMISSION";
  reason_code: string;
  advisory: { label: string; text: string; note: string };
  pass_confidence: "Computed" | "Estimated" | "Unverified";
  spec_confidence: "Computed" | "Estimated" | "Unverified";
  source: string | null;
};

export type UserActivity = {
  id: string;
  name: string;
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  days: number[];    // Day indices in horizon [0, 1, 2]
  usesRf: boolean;
  sensitivity: "Normal" | "Sensitive";
  color?: string;
};

export type ActivityOverlapResult = {
  activity: UserActivity;
  daysAnalyzed: number;
  daysOverlapped: number;
  status: "Clear" | "Limited" | "Overlaps";
  worstSensor: "SAR" | "OPTICAL" | "RF" | null;
  satellites: string[];
  overlappingWindowsCount: number;
};

export type ActivityReport = {
  summary: string;
  totalActivities: number;
  effectiveOverlapsCount: number;
  results: ActivityOverlapResult[];
};

export type ChhayaExposure = {
  site: { lat: number; lon: number };
  hours: number;
  emitting: boolean;
  generated_utc: string;
  historical?: boolean;
  as_of?: string | null;
  epochs_used?: Record<string, string>;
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
  historical?: boolean;
  as_of?: string | null;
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

export type RouteWaypoint = {
  lat: number;
  lon: number;
  name?: string;
};

export type RouteSamplePoint = {
  index: number;
  lat: number;
  lon: number;
  cum_dist_km: number;
  offset_s: number;
  eta_utc: string;
  exposure: number;
  risk: "HIGH" | "MEDIUM" | "LOW" | "EMISSION" | "QUIET";
  satellite: string | null;
  sensor: string | null;
  advisory: { label: string; text: string; note?: string } | null;
  reason_code?: string;
  spec_confidence: string | null;
};

export type RouteWorstSegment = {
  from_index: number;
  to_index: number;
  from_km: number;
  to_km: number;
  exposure: number;
  risk: "HIGH" | "MEDIUM" | "LOW" | "EMISSION" | "QUIET";
  satellite: string | null;
  sensor: string | null;
  advisory: { label: string; text: string } | null;
};

export type RouteCandidate = {
  depart_utc: string;
  score: number;
  worst_segment: RouteWorstSegment | null;
  points: RouteSamplePoint[];
};

export type RouteSummary = {
  total_distance_km: number;
  speed_kmh: number;
  duration_hours: number;
  sample_point_count: number;
  emitting: boolean;
  search_hours: number;
  step_min: number;
};

export type RouteResponse = {
  route_summary: RouteSummary;
  candidates: RouteCandidate[];
  best: {
    depart_utc: string;
    score: number;
    points: RouteSamplePoint[];
    worst_segment: RouteWorstSegment | null;
  };
  baselines: {
    depart_now: number;
    mean: number;
    median: number;
  };
  improvement_vs_now: number;
  improvement_vs_mean: number;
  meaningful: boolean;
  note: string;
  top_5: { depart_utc: string; score: number }[];
  confidence: Record<string, string>;
  freshness: {
    tles: { satellite: string; tle_age_days: number; source: string }[];
    cloud_sources: string[];
  };
  skipped: string[];
  disclaimer: string;
  timing_ms: number;
};

export type RouteReq = {
  waypoints: RouteWaypoint[];
  speed_kmh?: number;
  search_hours?: number;
  step_min?: number;
  emitting?: boolean;
};


export type CaseFileSource = {
  name: string;
  url: string;
};

export type CaseFileItem = {
  claim: string;
  status: "Reported" | "Disputed" | "Unverified";
  sources: CaseFileSource[];
};

export type CaseFileEntry = {
  year: number;
  title: string;
  summary: string;
  documented_not_recomputed?: boolean;
  items: CaseFileItem[];
};

export type ManeuverEvent = {
  epoch_iso: string;
  prev_epoch_iso: string;
  delta_a_km: number;
  delta_a_corrected_km: number;
  delta_inc_deg: number;
  delta_ecc: number;
  dt_days: number;
  reasons: string[];
  label: string;
};

export type ManeuverSatellite = {
  satellite: string;
  norad_id: number;
  sensor?: string;
  confidence: "Estimated" | "Computed" | "Unverified";
  snapshots_count: number;
  maneuver_detected: boolean;
  explanation: string;
  latest_elements?: {
    a_km: number;
    inc_deg: number;
    ecc: number;
    epoch_iso: string;
  } | null;
  latest_delta?: {
    epoch_iso: string;
    prev_epoch_iso: string;
    delta_a_km: number;
    delta_a_corrected_km: number;
    delta_inc_deg: number;
    delta_ecc: number;
    dt_days: number;
  } | null;
  events: ManeuverEvent[];
};

export type ManeuverResponse = {
  generated_utc: string;
  thresholds: { delta_a_km: number; delta_inc_deg: number };
  satellites: ManeuverSatellite[];
};

export type SindoorSatelliteComparison = {
  satellite: string;
  norad_id: number;
  sensor: string;
  effective_windows_before_may7: number;
  effective_windows_after_may7: number;
  mean_duration_before_s: number;
  mean_duration_after_s: number;
  change_detected: boolean;
};

export type SindoorReplayResponse = {
  site: { name: string; lat: number; lon: number };
  as_of: string;
  boundary_utc: string;
  historical: boolean;
  change_detected: boolean;
  summary_note: string;
  satellites: SindoorSatelliteComparison[];
  impact?: ChhayaImpact;
  windows?: ChhayaWindow[];
};


export type WhatIfDiff = {
  score_delta: number;
  windows_added: number;
  windows_removed: number;
  windows_shifted_s: number;
  quiet_hours_delta: number;
  risk_class_changes: number;
};

export type WhatIfResult = {
  baseline: {
    exposure_score: number;
    quiet_hours: number;
    windows: ChhayaWindow[];
  };
  scenario: {
    satellite: string;
    delta_a_km: number;
    reach_km: number;
    maneuver_at_hours: number;
    a_orig_km?: number;
    a_new_km?: number;
    exposure_score: number;
    quiet_hours: number;
    windows: ChhayaWindow[];
    target_windows: ChhayaWindow[];
    track?: [string, number, number, number][];
  };
  diff: WhatIfDiff;
  labels: string[];
  assumptions: string[];
};
