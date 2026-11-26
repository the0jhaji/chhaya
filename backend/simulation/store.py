"""In-memory simulation results. Process-local; not a database."""

from __future__ import annotations

from simulation.models import SimulationResult


class SimulationStore:
    def __init__(self) -> None:
        self._items: dict[str, SimulationResult] = {}

    def put(self, result: SimulationResult) -> None:
        self._items[result.simulation_id] = result

    def get(self, simulation_id: str) -> SimulationResult | None:
        return self._items.get(simulation_id)

    def clear(self) -> None:
        self._items.clear()
