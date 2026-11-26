import ast
from pathlib import Path

import pytest

from simulation.catalog import ScenarioCatalog
from simulation.engine import resolve_config, run_simulation
from simulation.errors import InvalidSimulationConfig
from simulation.geo import spatial_distance_m
from simulation.metrics import calculate_metrics
from simulation.models import (
    EntityState,
    Position,
    ResolvedConfig,
    Scenario,
    SimulationRunRequest,
    StateSnapshot,
)

SCENARIO_DIR = Path(__file__).resolve().parents[1] / "data" / "scenarios"
SIMULATION_DIR = Path(__file__).resolve().parents[1] / "simulation"


def _run(scenario_id: str, seed: int = 42, **overrides: int):
    catalog = ScenarioCatalog(SCENARIO_DIR)
    scenario = catalog.get(scenario_id)
    assert scenario is not None
    request = SimulationRunRequest(scenario_id=scenario_id, seed=seed, **overrides)
    config = resolve_config(scenario, request)
    return scenario, run_simulation(scenario, config, simulation_id=f"test-{scenario_id}-{seed}")


def _entity(result, snapshot_index: int, entity_id: str):
    found = {entity.id: entity for entity in result.snapshots[snapshot_index].entities}
    return found[entity_id]


def test_simulation_package_does_not_import_fastapi() -> None:
    for path in SIMULATION_DIR.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                continue
            assert all(not name.startswith("fastapi") and not name.startswith("app") for name in names)


def test_initialization_matches_scenario_positions() -> None:
    scenario, result = _run("vela-chain-survey")
    assert result.execution.status == "completed"
    assert result.clock_start_s == 0
    assert result.snapshots[0].time_s == 0
    buoy = _entity(result, 0, "anchor-buoy")
    original = next(entity for entity in scenario.entities if entity.id == "anchor-buoy")
    assert buoy.position.lat == original.position.lat
    assert buoy.position.lon == original.position.lon
    assert buoy.status == "idle"


def test_stepping_and_completion() -> None:
    _scenario, result = _run("vela-chain-survey")
    times = [snapshot.time_s for snapshot in result.snapshots]
    assert times == [0, 300, 600, 900, 1200, 1500, 1800]
    assert result.clock_end_s == 1800
    assert result.metrics.step_count == 6
    assert result.metrics.snapshot_count == 7
    assert len(result.final_entities) == 3


def test_entity_state_updates_and_stationary_entity_stays_put() -> None:
    _scenario, result = _run("vela-chain-survey", seed=5)
    start = _entity(result, 0, "survey-skiff").position
    end = _entity(result, -1, "survey-skiff").position
    assert (start.lat, start.lon) != (end.lat, end.lon)

    buoy_start = _entity(result, 0, "anchor-buoy").position
    buoy_end = _entity(result, -1, "anchor-buoy").position
    assert buoy_start.lat == buoy_end.lat
    assert buoy_start.lon == buoy_end.lon

    buoy_metrics = next(item for item in result.metrics.entities if item.entity_id == "anchor-buoy")
    assert buoy_metrics.distance_m == 0
    assert buoy_metrics.moving is False

    skiff_metrics = next(item for item in result.metrics.entities if item.entity_id == "survey-skiff")
    assert skiff_metrics.distance_m > 1000
    assert skiff_metrics.moving is True


def test_same_seed_is_deterministic_and_other_seed_differs() -> None:
    _scenario, first = _run("vela-chain-survey", seed=3)
    _scenario, second = _run("vela-chain-survey", seed=3)
    _scenario, third = _run("vela-chain-survey", seed=9)
    assert first.snapshots == second.snapshots
    assert first.events == second.events
    assert first.metrics == second.metrics
    assert first.snapshots != third.snapshots


def test_proximity_event_comes_from_geometry() -> None:
    _scenario, result = _run("amber-ridge-relay", seed=1)
    proximity = [event for event in result.events if event.event_type == "proximity"]
    assert proximity
    assert result.metrics.event_count == len(result.events)
    assert result.metrics.time_to_first_event_s == min(event.time_s for event in result.events)


def test_orbit_entity_moves_and_stays_inside_bounds() -> None:
    scenario, result = _run("lumen-caldera-watch", seed=2)
    start = _entity(result, 0, "loop-platform").position
    end = _entity(result, -1, "loop-platform").position
    assert (start.lat, start.lon) != (end.lat, end.lon)
    env = scenario.environment
    for snapshot in result.snapshots:
        for entity in snapshot.entities:
            assert env.min_lat <= entity.position.lat <= env.max_lat
            assert env.min_lon <= entity.position.lon <= env.max_lon


def test_boundary_contact_keeps_entity_inside() -> None:
    scenario = Scenario.model_validate(
        {
            "id": "edge-case",
            "name": "Edge Case",
            "description": "Entity aimed at the northern edge of a fictional box.",
            "category": "test",
            "duration_seconds": 20,
            "step_seconds": 10,
            "environment": {
                "name": "Edge Box",
                "description": "Tiny fictional box.",
                "min_lat": 0.0,
                "max_lat": 0.05,
                "min_lon": 0.0,
                "max_lon": 0.2,
            },
            "entities": [
                {
                    "id": "runner",
                    "entity_type": "marker",
                    "name": "Runner",
                    "position": {"lat": 0.04, "lon": 0.1, "altitude_m": 0},
                    "motion": {"kind": "constant_velocity", "speed_mps": 80, "heading_deg": 0},
                    "status": "active",
                }
            ],
            "metadata": {"fictional": True, "assumptions": ["box is synthetic"], "notes": "test"},
        }
    )
    config = resolve_config(scenario, SimulationRunRequest(scenario_id=scenario.id, seed=1))
    result = run_simulation(scenario, config, simulation_id="edge")
    assert any(event.event_type == "boundary_contact" for event in result.events)
    for snapshot in result.snapshots:
        assert snapshot.entities[0].position.lat <= 0.05
    assert result.final_entities[0].status == "constrained"


def test_invalid_timing_is_rejected() -> None:
    scenario = ScenarioCatalog(SCENARIO_DIR).get("vela-chain-survey")
    assert scenario is not None
    request = SimulationRunRequest(scenario_id=scenario.id, duration_seconds=100, step_seconds=30)
    with pytest.raises(InvalidSimulationConfig):
        resolve_config(scenario, request)

    too_many = SimulationRunRequest(scenario_id=scenario.id, duration_seconds=5000, step_seconds=1)
    with pytest.raises(InvalidSimulationConfig):
        resolve_config(scenario, too_many)


def test_metrics_distance_matches_snapshot_positions() -> None:
    scenario = ScenarioCatalog(SCENARIO_DIR).get("vela-chain-survey")
    assert scenario is not None
    start = Position(lat=-12.2, lon=151.3, altitude_m=0)
    end = Position(lat=-12.19, lon=151.3, altitude_m=0)
    state = EntityState(
        id="marker-1",
        entity_type="marker",
        name="Marker",
        position=start,
        heading_deg=0,
        speed_mps=0,
        status="active",
    )
    end_state = state.model_copy(update={"position": end})
    snapshots = [
        StateSnapshot(time_s=0, entities=[state]),
        StateSnapshot(time_s=10, entities=[end_state]),
    ]
    config = ResolvedConfig(
        scenario_id=scenario.id,
        duration_seconds=10,
        step_seconds=10,
        seed=1,
        step_count=1,
    )
    metrics = calculate_metrics(scenario, snapshots, [], config)
    expected = spatial_distance_m(-12.2, 151.3, 0, -12.19, 151.3, 0)
    assert metrics.total_distance_m == pytest.approx(expected, rel=1e-6)
    assert metrics.entities[0].moving is True
    assert metrics.event_count == 0
    assert metrics.time_to_first_event_s is None


def test_all_bundled_scenarios_complete() -> None:
    catalog = ScenarioCatalog(SCENARIO_DIR)
    for scenario in catalog.list():
        config = resolve_config(scenario, SimulationRunRequest(scenario_id=scenario.id, seed=11))
        result = run_simulation(scenario, config, simulation_id=f"bundle-{scenario.id}")
        assert result.scenario_id == scenario.id
        assert result.metadata.fictional is True
        assert result.metrics.entity_count == len(scenario.entities)
        assert result.schema_version == "1.0"
        assert result.execution.status == "completed"
