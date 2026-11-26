"""Application service that wires the catalog, engine, and result store."""

from __future__ import annotations

from simulation.catalog import ScenarioCatalog, summarize
from simulation.engine import resolve_config, run_simulation
from simulation.errors import ScenarioNotFoundError, SimulationNotFoundError
from simulation.models import (
    Scenario,
    ScenarioSummary,
    SimulationResult,
    SimulationRunRequest,
    SimulationStatus,
)
from simulation.store import SimulationStore


class SimulationService:
    def __init__(self, catalog: ScenarioCatalog | None = None, store: SimulationStore | None = None) -> None:
        self.catalog = catalog or ScenarioCatalog()
        self.store = store or SimulationStore()

    def list_scenarios(self) -> list[ScenarioSummary]:
        return [summarize(scenario) for scenario in self.catalog.list()]

    def get_scenario(self, scenario_id: str) -> Scenario:
        scenario = self.catalog.get(scenario_id)
        if scenario is None:
            raise ScenarioNotFoundError(scenario_id)
        return scenario

    def run(self, request: SimulationRunRequest) -> SimulationResult:
        scenario = self.get_scenario(request.scenario_id)
        config = resolve_config(scenario, request)
        result = run_simulation(scenario, config)
        self.store.put(result)
        return result

    def get_result(self, simulation_id: str) -> SimulationResult:
        result = self.store.get(simulation_id)
        if result is None:
            raise SimulationNotFoundError(simulation_id)
        return result

    def get_status(self, simulation_id: str) -> SimulationStatus:
        result = self.get_result(simulation_id)
        return SimulationStatus(
            simulation_id=result.simulation_id,
            scenario_id=result.scenario_id,
            status=result.execution.status,
            snapshot_count=len(result.snapshots),
            clock_end_s=result.clock_end_s,
        )


_service: SimulationService | None = None


def get_simulation_service() -> SimulationService:
    global _service
    if _service is None:
        _service = SimulationService()
    return _service
