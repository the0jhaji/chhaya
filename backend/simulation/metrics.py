"""Metrics derived only from simulation snapshots and events."""

from __future__ import annotations

import math

from simulation.geo import spatial_distance_m
from simulation.models import (
    EntityMetrics,
    ResolvedConfig,
    Scenario,
    SimulationEvent,
    SimulationMetrics,
    StateSnapshot,
)

COVERAGE_ROWS = 4
COVERAGE_COLS = 4


def calculate_metrics(
    scenario: Scenario,
    snapshots: list[StateSnapshot],
    events: list[SimulationEvent],
    config: ResolvedConfig,
) -> SimulationMetrics:
    if not snapshots:
        raise ValueError("metrics require at least one snapshot")

    by_entity: dict[str, list[tuple[float, float, float]]] = {}
    for snapshot in snapshots:
        for entity in snapshot.entities:
            track = by_entity.setdefault(entity.id, [])
            track.append((entity.position.lat, entity.position.lon, entity.position.altitude_m))

    if config.step_count != max(0, len(snapshots) - 1):
        raise ValueError("snapshot count does not match configuration")

    elapsed_s = snapshots[-1].time_s - snapshots[0].time_s
    entity_metrics: list[EntityMetrics] = []
    inefficiencies: list[float] = []

    for entity_id in sorted(by_entity):
        track = by_entity[entity_id]
        distance = 0.0
        for previous, current in zip(track, track[1:]):
            distance += spatial_distance_m(*previous, *current)
        start = track[0]
        end = track[-1]
        displacement = spatial_distance_m(*start, *end)
        average_speed = distance / elapsed_s if elapsed_s > 0 else 0.0
        moving = distance > 1.0
        entity_metrics.append(
            EntityMetrics(
                entity_id=entity_id,
                distance_m=_round(distance),
                displacement_m=_round(displacement),
                average_speed_mps=_round(average_speed),
                moving=moving,
            )
        )
        if distance > 1.0:
            inefficiencies.append(max(0.0, 1.0 - (displacement / distance)))

    total_distance = sum(item.distance_m for item in entity_metrics)
    mean_speed = (
        sum(item.average_speed_mps for item in entity_metrics) / len(entity_metrics)
        if entity_metrics
        else 0.0
    )
    moving_count = sum(1 for item in entity_metrics if item.moving)
    activity_ratio = moving_count / len(entity_metrics) if entity_metrics else 0.0
    uncertainty = sum(inefficiencies) / len(inefficiencies) if inefficiencies else 0.0
    step_count = max(0, len(snapshots) - 1)
    sample_factor = min(1.0, step_count / 8) if step_count else 0.0
    confidence = 0.5 + 0.4 * (1.0 - uncertainty) * (0.5 + 0.5 * sample_factor)
    confidence = max(0.0, min(0.99, confidence))

    all_positions = [point for track in by_entity.values() for point in track]
    final_positions = [track[-1] for track in by_entity.values()]
    return SimulationMetrics(
        step_count=step_count,
        snapshot_count=len(snapshots),
        entity_count=len(entity_metrics),
        event_count=len(events),
        total_distance_m=_round(total_distance),
        mean_speed_mps=_round(mean_speed),
        activity_ratio=_round(activity_ratio),
        spatial_spread_m=_round(_spatial_spread(final_positions)),
        uncertainty_index=_round(uncertainty),
        coverage_ratio=_round(_coverage_ratio(scenario, all_positions)),
        confidence=_round(confidence),
        time_to_first_event_s=_first_event_time(events),
        entities=entity_metrics,
    )


def _spatial_spread(positions: list[tuple[float, float, float]]) -> float:
    if not positions:
        return 0.0
    mean_lat = sum(point[0] for point in positions) / len(positions)
    mean_lon = sum(point[1] for point in positions) / len(positions)
    mean_alt = sum(point[2] for point in positions) / len(positions)
    squares = [
        spatial_distance_m(lat, lon, alt, mean_lat, mean_lon, mean_alt) ** 2
        for lat, lon, alt in positions
    ]
    return math.sqrt(sum(squares) / len(squares))


def _coverage_ratio(scenario: Scenario, positions: list[tuple[float, float, float]]) -> float:
    env = scenario.environment
    lat_span = env.max_lat - env.min_lat
    lon_span = env.max_lon - env.min_lon
    cells: set[tuple[int, int]] = set()
    for lat, lon, _alt in positions:
        row = int((lat - env.min_lat) / lat_span * COVERAGE_ROWS)
        col = int((lon - env.min_lon) / lon_span * COVERAGE_COLS)
        row = min(max(row, 0), COVERAGE_ROWS - 1)
        col = min(max(col, 0), COVERAGE_COLS - 1)
        cells.add((row, col))
    return len(cells) / (COVERAGE_ROWS * COVERAGE_COLS)


def _first_event_time(events: list[SimulationEvent]) -> float | None:
    if not events:
        return None
    return min(event.time_s for event in events)


def _round(value: float) -> float:
    return round(value, 6)
