"""Pydantic models for scenarios, runs, and simulation results."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from simulation.geo import METERS_PER_DEG_LAT, meters_per_deg_lon

MAX_STEPS = 500
SCHEMA_VERSION = "1.0"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Position(StrictModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    altitude_m: float = Field(default=0.0, ge=-500, le=100_000)


class MotionModel(StrictModel):
    kind: Literal["stationary", "constant_velocity", "orbit"] = "stationary"
    speed_mps: float = Field(default=0.0, ge=0, le=100)
    heading_deg: float = Field(default=0.0, ge=0, lt=360)
    center_lat: float | None = Field(default=None, ge=-90, le=90)
    center_lon: float | None = Field(default=None, ge=-180, le=180)
    radius_m: float | None = Field(default=None, ge=0, le=200_000)
    angular_speed_deg_per_s: float = Field(default=0.0, ge=-5, le=5)

    @model_validator(mode="after")
    def check_kind(self) -> MotionModel:
        if self.kind == "stationary" and self.speed_mps != 0:
            raise ValueError("stationary entities must have speed_mps of 0")
        if self.kind == "orbit":
            if self.center_lat is None or self.center_lon is None or self.radius_m is None:
                raise ValueError("orbit motion requires center_lat, center_lon, and radius_m")
            if self.radius_m <= 0:
                raise ValueError("orbit radius_m must be positive")
        return self


class EntityDefinition(StrictModel):
    id: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=1, max_length=64)
    entity_type: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    position: Position
    motion: MotionModel = Field(default_factory=MotionModel)
    status: Literal["active", "idle", "standby"] = "active"
    metadata: dict[str, str | int | float | bool] = Field(default_factory=dict)


class Environment(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1)
    min_lat: float = Field(ge=-90, le=90)
    max_lat: float = Field(ge=-90, le=90)
    min_lon: float = Field(ge=-180, le=180)
    max_lon: float = Field(ge=-180, le=180)

    @model_validator(mode="after")
    def check_span(self) -> Environment:
        if self.max_lat <= self.min_lat:
            raise ValueError("max_lat must be greater than min_lat")
        if self.max_lon <= self.min_lon:
            raise ValueError("max_lon must be greater than min_lon")
        return self


class ScenarioMetadata(StrictModel):
    fictional: bool = True
    assumptions: list[str] = Field(default_factory=list)
    notes: str = ""

    @model_validator(mode="after")
    def must_be_fictional(self) -> ScenarioMetadata:
        if not self.fictional:
            raise ValueError("scenarios must be marked fictional")
        return self


class Scenario(StrictModel):
    id: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1)
    category: str = Field(min_length=1, max_length=64)
    duration_seconds: int = Field(ge=1, le=86_400)
    step_seconds: int = Field(ge=1, le=3_600)
    environment: Environment
    entities: list[EntityDefinition] = Field(min_length=1, max_length=20)
    metadata: ScenarioMetadata = Field(default_factory=ScenarioMetadata)

    @model_validator(mode="after")
    def check_consistency(self) -> Scenario:
        if self.step_seconds > self.duration_seconds:
            raise ValueError("step_seconds cannot exceed duration_seconds")
        if self.duration_seconds % self.step_seconds != 0:
            raise ValueError("duration_seconds must be divisible by step_seconds")
        if self.duration_seconds // self.step_seconds > MAX_STEPS:
            raise ValueError(f"scenario produces more than {MAX_STEPS} steps")

        ids = [entity.id for entity in self.entities]
        if len(ids) != len(set(ids)):
            raise ValueError("entity ids must be unique")

        env = self.environment
        for entity in self.entities:
            _require_inside(env, entity.position.lat, entity.position.lon, entity.id)
            if entity.motion.kind == "orbit":
                _require_orbit_inside(env, entity)
        return self


class ScenarioSummary(StrictModel):
    id: str
    name: str
    description: str
    category: str
    duration_seconds: int
    step_seconds: int
    entity_count: int
    fictional: bool


class SimulationRunRequest(StrictModel):
    scenario_id: str = Field(min_length=1, max_length=64)
    duration_seconds: int | None = Field(default=None, ge=1, le=86_400)
    step_seconds: int | None = Field(default=None, ge=1, le=3_600)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class ResolvedConfig(StrictModel):
    scenario_id: str
    duration_seconds: int
    step_seconds: int
    seed: int
    step_count: int


class EntityState(StrictModel):
    id: str
    entity_type: str
    name: str
    position: Position
    heading_deg: float
    speed_mps: float
    status: Literal["active", "idle", "standby", "constrained"]
    metadata: dict[str, str | int | float | bool] = Field(default_factory=dict)


class StateSnapshot(StrictModel):
    time_s: float
    entities: list[EntityState]


class SimulationEvent(StrictModel):
    time_s: float
    event_type: Literal["boundary_contact", "proximity"]
    entity_ids: list[str]
    message: str


class EntityMetrics(StrictModel):
    entity_id: str
    distance_m: float
    displacement_m: float
    average_speed_mps: float
    moving: bool


class SimulationMetrics(StrictModel):
    step_count: int
    snapshot_count: int
    entity_count: int
    event_count: int
    total_distance_m: float
    mean_speed_mps: float
    activity_ratio: float
    spatial_spread_m: float
    uncertainty_index: float
    coverage_ratio: float
    confidence: float
    time_to_first_event_s: float | None
    entities: list[EntityMetrics]


class ExecutionInfo(StrictModel):
    status: Literal["completed"]
    started_at: datetime
    finished_at: datetime
    elapsed_ms: float
    engine_version: str


class SimulationMetadata(StrictModel):
    fictional: bool
    engine_version: str
    scenario_name: str
    scenario_category: str
    assumptions: list[str]
    seed: int
    notes: str


class SimulationResult(StrictModel):
    schema_version: str = SCHEMA_VERSION
    simulation_id: str
    scenario_id: str
    configuration: ResolvedConfig
    clock_start_s: float
    clock_end_s: float
    execution: ExecutionInfo
    snapshots: list[StateSnapshot]
    final_entities: list[EntityState]
    events: list[SimulationEvent]
    metrics: SimulationMetrics
    metadata: SimulationMetadata


class SimulationStatus(StrictModel):
    simulation_id: str
    scenario_id: str
    status: Literal["completed"]
    snapshot_count: int
    clock_end_s: float


def _require_inside(env: Environment, lat: float, lon: float, entity_id: str) -> None:
    if not (env.min_lat <= lat <= env.max_lat and env.min_lon <= lon <= env.max_lon):
        raise ValueError(f"entity '{entity_id}' starts outside the environment bounds")


def _require_orbit_inside(env: Environment, entity: EntityDefinition) -> None:
    motion = entity.motion
    assert motion.center_lat is not None
    assert motion.center_lon is not None
    assert motion.radius_m is not None
    lat_radius = motion.radius_m / METERS_PER_DEG_LAT
    lon_radius = motion.radius_m / meters_per_deg_lon(motion.center_lat)
    if not (
        env.min_lat <= motion.center_lat - lat_radius
        and motion.center_lat + lat_radius <= env.max_lat
        and env.min_lon <= motion.center_lon - lon_radius
        and motion.center_lon + lon_radius <= env.max_lon
    ):
        raise ValueError(f"entity '{entity.id}' orbit does not fit inside the environment")
    # Touch math so a zero cosine edge stays explicit for readers of the check above.
    if not math.isfinite(lat_radius) or not math.isfinite(lon_radius):
        raise ValueError(f"entity '{entity.id}' orbit radius is not finite")
