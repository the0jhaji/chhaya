from fastapi import APIRouter, HTTPException

from app.services.simulation_service import get_simulation_service
from simulation.errors import InvalidSimulationConfig, ScenarioNotFoundError, SimulationNotFoundError
from simulation.models import Scenario, ScenarioSummary, SimulationResult, SimulationRunRequest, SimulationStatus

router = APIRouter(prefix="/api")


@router.get("/status", tags=["status"])
def api_status() -> dict[str, str]:
    return {"status": "ready", "phase": "1-foundation"}


@router.get("/scenarios", response_model=list[ScenarioSummary], tags=["scenarios"])
def list_scenarios() -> list[ScenarioSummary]:
    return get_simulation_service().list_scenarios()


@router.get("/scenarios/{scenario_id}", response_model=Scenario, tags=["scenarios"])
def get_scenario(scenario_id: str) -> Scenario:
    try:
        return get_simulation_service().get_scenario(scenario_id)
    except ScenarioNotFoundError as exc:
        raise _error(404, "scenario_not_found", str(exc)) from exc


@router.post("/simulation/run", response_model=SimulationResult, tags=["simulation"])
def run_simulation(request: SimulationRunRequest) -> SimulationResult:
    try:
        return get_simulation_service().run(request)
    except ScenarioNotFoundError as exc:
        raise _error(404, "scenario_not_found", str(exc)) from exc
    except InvalidSimulationConfig as exc:
        raise _error(422, "invalid_simulation_config", str(exc)) from exc


@router.get("/simulation/{simulation_id}", response_model=SimulationResult, tags=["simulation"])
def get_simulation(simulation_id: str) -> SimulationResult:
    try:
        return get_simulation_service().get_result(simulation_id)
    except SimulationNotFoundError as exc:
        raise _error(404, "simulation_not_found", str(exc)) from exc


@router.get("/simulation/{simulation_id}/status", response_model=SimulationStatus, tags=["simulation"])
def get_simulation_status(simulation_id: str) -> SimulationStatus:
    try:
        return get_simulation_service().get_status(simulation_id)
    except SimulationNotFoundError as exc:
        raise _error(404, "simulation_not_found", str(exc)) from exc


def _error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"error": code, "message": message})
