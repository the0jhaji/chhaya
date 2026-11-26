"""Deterministic synthetic simulation engine."""

from __future__ import annotations

import math
import random
import time
import uuid
from datetime import datetime, timezone

from simulation import ENGINE_VERSION
from simulation.errors import InvalidSimulationConfig
from simulation.geo import METERS_PER_DEG_LAT, meters_per_deg_lon, spatial_distance_m
from simulation.metrics import calculate_metrics
from simulation.models import (
    MAX_STEPS,
    EntityState,
    Environment,
    Position,
    ResolvedConfig,
    Scenario,
    SimulationEvent,
    SimulationMetadata,
    SimulationResult,
    SimulationRunRequest,
    StateSnapshot,
)

PROXIMITY_THRESHOLD_M = 8_000.0
HEADING_JITTER_DEG = 16.0


class _RuntimeEntity:
    def __init__(self, source_id: str, entity_type: str, name: str, lat: float, lon: float, altitude_m: float, heading_deg: float, speed_mps: float, status: str, metadata: dict[str, str | int | float | bool], motion_kind: str, angular_speed_deg_per_s: float, center_lat: float | None, center_lon: float | None, radius_m: float | None, angle_rad: float) -> None:
        self.id = source_id
        self.entity_type = entity_type
        self.name = name
        self.lat = lat
        self.lon = lon
        self.altitude_m = altitude_m
        self.heading_deg = heading_deg
        self.speed_mps = speed_mps
        self.base_status = status
        self.status = status
        self.metadata = metadata
        self.motion_kind = motion_kind
        self.angular_speed_deg_per_s = angular_speed_deg_per_s
        self.center_lat = center_lat
        self.center_lon = center_lon
        self.radius_m = radius_m
        self.angle_rad = angle_rad

    def to_state(self) -> EntityState:
        return EntityState(
            id=self.id,
            entity_type=self.entity_type,
            name=self.name,
            position=Position(lat=self.lat, lon=self.lon, altitude_m=self.altitude_m),
            heading_deg=round(self.heading_deg % 360, 6),
            speed_mps=round(self.speed_mps, 6),
            status=self.status,  # type: ignore[arg-type]
            metadata=dict(self.metadata),
        )


def resolve_config(scenario: Scenario, request: SimulationRunRequest) -> ResolvedConfig:
    duration = scenario.duration_seconds if request.duration_seconds is None else request.duration_seconds
    step = scenario.step_seconds if request.step_seconds is None else request.step_seconds
    if step > duration:
        raise InvalidSimulationConfig("step_seconds cannot exceed duration_seconds")
    if duration % step != 0:
        raise InvalidSimulationConfig("duration_seconds must be divisible by step_seconds")
    step_count = duration // step
    if step_count < 1 or step_count > MAX_STEPS:
        raise InvalidSimulationConfig(f"step count must be between 1 and {MAX_STEPS}")
    return ResolvedConfig(
        scenario_id=scenario.id,
        duration_seconds=duration,
        step_seconds=step,
        seed=request.seed,
        step_count=step_count,
    )


def run_simulation(
    scenario: Scenario,
    config: ResolvedConfig,
    simulation_id: str | None = None,
    started_at: datetime | None = None,
) -> SimulationResult:
    if config.scenario_id != scenario.id:
        raise InvalidSimulationConfig("configuration scenario_id does not match the scenario")
    if config.step_count < 1 or config.step_seconds < 1:
        raise InvalidSimulationConfig("configuration must advance at least one step")

    started = started_at or datetime.now(timezone.utc)
    timer = time.perf_counter()
    rng = random.Random(config.seed)
    entities = _initialize(scenario)
    events: list[SimulationEvent] = []
    proximity_pairs: set[tuple[str, str]] = set()
    snapshots: list[StateSnapshot] = []

    _record_proximity(entities, 0.0, events, proximity_pairs)
    snapshots.append(_snapshot(0.0, entities))

    for step_index in range(1, config.step_count + 1):
        time_s = float(step_index * config.step_seconds)
        for entity in entities:
            _advance(entity, config.step_seconds, rng)
            constrained = _clamp_to_environment(entity, scenario.environment)
            entity.status = "constrained" if constrained else entity.base_status
            if constrained:
                events.append(
                    SimulationEvent(
                        time_s=time_s,
                        event_type="boundary_contact",
                        entity_ids=[entity.id],
                        message=f"{entity.name} reached the synthetic environment boundary",
                    )
                )
        _record_proximity(entities, time_s, events, proximity_pairs)
        snapshots.append(_snapshot(time_s, entities))

    finished = datetime.now(timezone.utc)
    metrics = calculate_metrics(scenario, snapshots, events, config)
    final_entities = snapshots[-1].entities
    return SimulationResult(
        simulation_id=simulation_id or str(uuid.uuid4()),
        scenario_id=scenario.id,
        configuration=config,
        clock_start_s=0.0,
        clock_end_s=float(config.duration_seconds),
        execution={
            "status": "completed",
            "started_at": started,
            "finished_at": finished,
            "elapsed_ms": round((time.perf_counter() - timer) * 1000, 3),
            "engine_version": ENGINE_VERSION,
        },
        snapshots=snapshots,
        final_entities=final_entities,
        events=events,
        metrics=metrics,
        metadata=SimulationMetadata(
            fictional=True,
            engine_version=ENGINE_VERSION,
            scenario_name=scenario.name,
            scenario_category=scenario.category,
            assumptions=list(scenario.metadata.assumptions),
            seed=config.seed,
            notes=scenario.metadata.notes,
        ),
    )


def _initialize(scenario: Scenario) -> list[_RuntimeEntity]:
    entities: list[_RuntimeEntity] = []
    for source in sorted(scenario.entities, key=lambda item: item.id):
        motion = source.motion
        angle = 0.0
        if motion.kind == "orbit":
            assert motion.center_lat is not None
            assert motion.center_lon is not None
            north_m = (source.position.lat - motion.center_lat) * METERS_PER_DEG_LAT
            east_m = (source.position.lon - motion.center_lon) * meters_per_deg_lon(motion.center_lat)
            angle = math.atan2(east_m, north_m)
        entities.append(
            _RuntimeEntity(
                source_id=source.id,
                entity_type=source.entity_type,
                name=source.name,
                lat=source.position.lat,
                lon=source.position.lon,
                altitude_m=source.position.altitude_m,
                heading_deg=motion.heading_deg,
                speed_mps=motion.speed_mps if motion.kind == "constant_velocity" else 0.0,
                status=source.status,
                metadata=dict(source.metadata),
                motion_kind=motion.kind,
                angular_speed_deg_per_s=motion.angular_speed_deg_per_s,
                center_lat=motion.center_lat,
                center_lon=motion.center_lon,
                radius_m=motion.radius_m,
                angle_rad=angle,
            )
        )
    return entities


def _advance(entity: _RuntimeEntity, step_seconds: int, rng: random.Random) -> None:
    if entity.motion_kind == "constant_velocity":
        jitter = (rng.random() - 0.5) * HEADING_JITTER_DEG
        entity.heading_deg = (entity.heading_deg + jitter) % 360
        distance = entity.speed_mps * step_seconds
        heading = math.radians(entity.heading_deg)
        entity.lat += distance * math.cos(heading) / METERS_PER_DEG_LAT
        entity.lon += distance * math.sin(heading) / meters_per_deg_lon(entity.lat)
        return

    if entity.motion_kind == "orbit":
        assert entity.center_lat is not None
        assert entity.center_lon is not None
        assert entity.radius_m is not None
        entity.angle_rad += math.radians(entity.angular_speed_deg_per_s) * step_seconds
        entity.lat = entity.center_lat + (entity.radius_m * math.cos(entity.angle_rad)) / METERS_PER_DEG_LAT
        entity.lon = entity.center_lon + (entity.radius_m * math.sin(entity.angle_rad)) / meters_per_deg_lon(
            entity.center_lat
        )
        north = -math.sin(entity.angle_rad)
        east = math.cos(entity.angle_rad)
        entity.heading_deg = math.degrees(math.atan2(east, north)) % 360
        entity.speed_mps = entity.radius_m * abs(math.radians(entity.angular_speed_deg_per_s))


def _clamp_to_environment(entity: _RuntimeEntity, env: Environment) -> bool:
    hit = False
    if entity.lat > env.max_lat:
        entity.lat = env.max_lat
        entity.heading_deg = (180 - entity.heading_deg) % 360
        hit = True
    elif entity.lat < env.min_lat:
        entity.lat = env.min_lat
        entity.heading_deg = (180 - entity.heading_deg) % 360
        hit = True
    if entity.lon > env.max_lon:
        entity.lon = env.max_lon
        entity.heading_deg = (-entity.heading_deg) % 360
        hit = True
    elif entity.lon < env.min_lon:
        entity.lon = env.min_lon
        entity.heading_deg = (-entity.heading_deg) % 360
        hit = True
    entity.lat = min(max(entity.lat, -90.0), 90.0)
    entity.lon = min(max(entity.lon, -180.0), 180.0)
    return hit


def _record_proximity(
    entities: list[_RuntimeEntity],
    time_s: float,
    events: list[SimulationEvent],
    active_pairs: set[tuple[str, str]],
) -> None:
    seen: set[tuple[str, str]] = set()
    for left_index, left in enumerate(entities):
        for right in entities[left_index + 1 :]:
            pair = (left.id, right.id)
            distance = spatial_distance_m(
                left.lat,
                left.lon,
                left.altitude_m,
                right.lat,
                right.lon,
                right.altitude_m,
            )
            if distance <= PROXIMITY_THRESHOLD_M:
                seen.add(pair)
                if pair not in active_pairs:
                    events.append(
                        SimulationEvent(
                            time_s=time_s,
                            event_type="proximity",
                            entity_ids=[left.id, right.id],
                            message=f"{left.name} and {right.name} are within {int(PROXIMITY_THRESHOLD_M)} m",
                        )
                    )
    active_pairs.clear()
    active_pairs.update(seen)


def _snapshot(time_s: float, entities: list[_RuntimeEntity]) -> StateSnapshot:
    return StateSnapshot(
        time_s=time_s,
        entities=[entity.to_state() for entity in sorted(entities, key=lambda item: item.id)],
    )
