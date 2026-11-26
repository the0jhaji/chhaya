"""Load and cache fictional scenario files."""

from __future__ import annotations

import json
from pathlib import Path

from pydantic import ValidationError

from simulation.errors import ScenarioLoadError
from simulation.models import Scenario, ScenarioSummary

DEFAULT_SCENARIO_DIR = Path(__file__).resolve().parents[1] / "data" / "scenarios"


class ScenarioCatalog:
    def __init__(self, directory: Path | None = None) -> None:
        self.directory = directory or DEFAULT_SCENARIO_DIR
        self._scenarios = self._load()

    def _load(self) -> dict[str, Scenario]:
        if not self.directory.is_dir():
            raise ScenarioLoadError(f"Scenario directory not found: {self.directory}")

        files = sorted(self.directory.glob("*.json"))
        if not files:
            raise ScenarioLoadError(f"No scenario files found in {self.directory}")

        found: dict[str, Scenario] = {}
        for path in files:
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                scenario = Scenario.model_validate(raw)
            except json.JSONDecodeError as exc:
                raise ScenarioLoadError(f"Invalid JSON in {path.name}: {exc}") from exc
            except ValidationError as exc:
                raise ScenarioLoadError(f"Invalid scenario file {path.name}: {exc}") from exc
            if scenario.id in found:
                raise ScenarioLoadError(f"Duplicate scenario id '{scenario.id}'")
            found[scenario.id] = scenario
        return found

    def list(self) -> list[Scenario]:
        return [self._scenarios[key] for key in sorted(self._scenarios)]

    def get(self, scenario_id: str) -> Scenario | None:
        return self._scenarios.get(scenario_id)


def summarize(scenario: Scenario) -> ScenarioSummary:
    return ScenarioSummary(
        id=scenario.id,
        name=scenario.name,
        description=scenario.description,
        category=scenario.category,
        duration_seconds=scenario.duration_seconds,
        step_seconds=scenario.step_seconds,
        entity_count=len(scenario.entities),
        fictional=scenario.metadata.fictional,
    )
