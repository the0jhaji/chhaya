"""Compact, simulation-derived context for model prompts."""
from simulation.models import SimulationResult


def prepare_context(result: SimulationResult) -> dict:
    snapshots = result.snapshots
    # Keep at most 12 evenly spaced frames while retaining endpoints.
    if len(snapshots) > 12:
        indexes = sorted({round(i * (len(snapshots) - 1) / 11) for i in range(12)})
        snapshots = [snapshots[i] for i in indexes]
    return {
        "notice": "Fictional synthetic simulation; not real-world observations.",
        "scenario": {"id": result.scenario_id, "name": result.metadata.scenario_name,
                     "category": result.metadata.scenario_category, "fictional": result.metadata.fictional,
                     "assumptions": result.metadata.assumptions, "notes": result.metadata.notes},
        "configuration": result.configuration.model_dump(),
        "metrics": result.metrics.model_dump(),
        "final_entities": [e.model_dump() for e in result.final_entities],
        "events": [e.model_dump() for e in result.events[:100]],
        "snapshots": [{"time_s": s.time_s, "entities": [
            {"id": e.id, "lat": e.position.lat, "lon": e.position.lon,
             "altitude_m": e.position.altitude_m, "speed_mps": e.speed_mps, "status": e.status}
            for e in s.entities]} for s in snapshots],
        "limitations": ["Deterministic synthetic motion model, not a real-world physical or sensor model.",
                        "Confidence is a heuristic index, not a statistically validated probability."],
    }
