import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from simulation.catalog import ScenarioCatalog
from simulation.errors import ScenarioLoadError
from simulation.models import Scenario

SCENARIO_DIR = Path(__file__).resolve().parents[1] / "data" / "scenarios"


def _base_scenario(**overrides: object) -> dict:
    payload = {
        "id": "demo-box",
        "name": "Demo Box",
        "description": "Synthetic box used by validation tests.",
        "category": "test",
        "duration_seconds": 100,
        "step_seconds": 10,
        "environment": {
            "name": "Demo Box",
            "description": "Small fictional bounds.",
            "min_lat": 0.0,
            "max_lat": 1.0,
            "min_lon": 0.0,
            "max_lon": 1.0,
        },
        "entities": [
            {
                "id": "marker-1",
                "entity_type": "marker",
                "name": "Marker 1",
                "position": {"lat": 0.2, "lon": 0.2, "altitude_m": 0},
                "motion": {"kind": "stationary", "speed_mps": 0, "heading_deg": 0},
                "status": "idle",
            }
        ],
        "metadata": {"fictional": True, "assumptions": ["flat surface"], "notes": "test"},
    }
    payload.update(overrides)
    return payload


def test_catalog_loads_predefined_scenarios() -> None:
    catalog = ScenarioCatalog(SCENARIO_DIR)
    scenarios = catalog.list()
    ids = [scenario.id for scenario in scenarios]
    assert ids == ["amber-ridge-relay", "lumen-caldera-watch", "vela-chain-survey"]
    assert all(scenario.metadata.fictional for scenario in scenarios)
    assert all(scenario.entities for scenario in scenarios)


def test_catalog_rejects_invalid_json(tmp_path: Path) -> None:
    (tmp_path / "bad.json").write_text("{", encoding="utf-8")
    with pytest.raises(ScenarioLoadError):
        ScenarioCatalog(tmp_path)


def test_catalog_rejects_duplicate_ids(tmp_path: Path) -> None:
    payload = json.dumps(_base_scenario())
    (tmp_path / "a.json").write_text(payload, encoding="utf-8")
    (tmp_path / "b.json").write_text(payload, encoding="utf-8")
    with pytest.raises(ScenarioLoadError, match="Duplicate"):
        ScenarioCatalog(tmp_path)


def test_catalog_rejects_missing_directory(tmp_path: Path) -> None:
    with pytest.raises(ScenarioLoadError):
        ScenarioCatalog(tmp_path / "missing")


def test_scenario_rejects_entity_outside_bounds() -> None:
    payload = _base_scenario()
    payload["entities"][0]["position"] = {"lat": 2.0, "lon": 0.2, "altitude_m": 0}
    with pytest.raises(ValidationError, match="outside"):
        Scenario.model_validate(payload)


def test_scenario_rejects_duplicate_entity_ids() -> None:
    payload = _base_scenario()
    payload["entities"].append(dict(payload["entities"][0]))
    with pytest.raises(ValidationError, match="unique"):
        Scenario.model_validate(payload)


def test_scenario_rejects_non_fictional_metadata() -> None:
    payload = _base_scenario()
    payload["metadata"] = {"fictional": False, "assumptions": [], "notes": ""}
    with pytest.raises(ValidationError, match="fictional"):
        Scenario.model_validate(payload)


def test_scenario_rejects_step_that_does_not_divide_duration() -> None:
    payload = _base_scenario(duration_seconds=100, step_seconds=30)
    with pytest.raises(ValidationError, match="divisible"):
        Scenario.model_validate(payload)


def test_scenario_rejects_orbit_that_leaves_bounds() -> None:
    payload = _base_scenario()
    payload["entities"][0]["motion"] = {
        "kind": "orbit",
        "speed_mps": 0,
        "heading_deg": 0,
        "center_lat": 0.2,
        "center_lon": 0.2,
        "radius_m": 100_000,
        "angular_speed_deg_per_s": 0.01,
    }
    with pytest.raises(ValidationError, match="orbit"):
        Scenario.model_validate(payload)
