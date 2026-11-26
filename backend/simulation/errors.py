"""Simulation-core errors. These stay independent of HTTP."""


class ScenarioNotFoundError(Exception):
    def __init__(self, scenario_id: str) -> None:
        self.scenario_id = scenario_id
        super().__init__(f"Unknown scenario '{scenario_id}'")


class ScenarioLoadError(Exception):
    """A scenario file or directory could not be loaded."""


class InvalidSimulationConfig(Exception):
    """Duration, step, or seed cannot produce a valid run."""


class SimulationNotFoundError(Exception):
    def __init__(self, simulation_id: str) -> None:
        self.simulation_id = simulation_id
        super().__init__(f"Unknown simulation '{simulation_id}'")
