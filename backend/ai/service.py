"""Groq-backed, simulation-grounded advisory generation."""
import json
import os

from ai.context import prepare_context
from ai.schemas import Briefing, QuestionAnswer
from simulation.models import SimulationResult


class AdvisoryUnavailable(Exception):
    pass


SYSTEM = """You are CHHAYA's simulation interpretation assistant. The provided scenario is fictional and synthetic.
Use only supplied context. Never invent metrics, entities, events, timestamps, or external facts. Distinguish calculated values from interpretation, explain uncertainty and limitations, and never provide real-world military tactics, targeting, surveillance evasion, or combat recommendations. If data does not answer a question, explicitly say it is unavailable. Return only JSON matching the requested schema. Keep advice analytical and non-operational."""


class AdvisoryService:
    def __init__(self, api_key: str | None = None, model: str | None = None, client=None):
        self.api_key = api_key if api_key is not None else os.getenv("GROQ_API_KEY", "")
        self.model = model or os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
        self.client = client

    def _generate(self, prompt: str, schema: dict) -> dict:
        if not self.api_key:
            raise AdvisoryUnavailable("AI advisory is unavailable: GROQ_API_KEY is not configured.")
        try:
            if self.client is None:
                from groq import Groq
                self.client = Groq(api_key=self.api_key, timeout=20.0, max_retries=1)
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
                temperature=0.2, max_tokens=1800,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                raise ValueError("empty response")
            decoded = json.loads(content)
            return schema.model_validate(decoded).model_dump()
        except AdvisoryUnavailable:
            raise
        except Exception as exc:
            raise AdvisoryUnavailable("AI advisory could not produce a valid response. Please retry.") from exc

    def briefing(self, result: SimulationResult) -> Briefing:
        context = prepare_context(result)
        try:
            data = self._generate("Create a specific briefing using this simulation context. Required fields: executive_summary, key_observations, patterns, entity_observations, event_summary, metric_interpretation, anomalies, limitations, confidence_interpretation, key_considerations, further_investigation. Do not add unsupported findings. Context: " + json.dumps(context), Briefing)
            return Briefing.model_validate(data)
        except AdvisoryUnavailable:
            return fallback_briefing(result)

    def answer(self, result: SimulationResult, question: str) -> QuestionAnswer:
        context = prepare_context(result)
        data = self._generate("Answer the user's question about this selected simulation. If unsupported, explicitly state the information is unavailable. Return answer and grounded boolean. Question: " + question + "\nContext: " + json.dumps(context), QuestionAnswer)
        return QuestionAnswer.model_validate(data)


def fallback_briefing(result: SimulationResult) -> Briefing:
    m = result.metrics
    movers = [x for x in m.entities if x.moving]
    names = {e.id: e.name for e in result.final_entities}
    events = ", ".join(f"{event.event_type} at {event.time_s:g}s ({', '.join(event.entity_ids)})" for event in result.events) or "No events were recorded."
    return Briefing(
        executive_summary=f"Synthetic run {result.metadata.scenario_name} completed for {result.clock_end_s:g} simulated seconds with {m.entity_count} entities and {m.event_count} recorded events.",
        key_observations=[f"{len(movers)} of {m.entity_count} entities moved.", f"Calculated total distance was {m.total_distance_m:g} m."],
        patterns=[f"{names.get(x.entity_id, x.entity_id)} traveled {x.distance_m:g} m with {x.displacement_m:g} m displacement." for x in m.entities],
        entity_observations=[f"{names.get(x.entity_id, x.entity_id)}: {x.distance_m:g} m distance; average speed {x.average_speed_mps:g} m/s." for x in m.entities],
        event_summary=events,
        metric_interpretation=[f"Calculated activity ratio: {m.activity_ratio:g}.", f"Calculated uncertainty index: {m.uncertainty_index:g}."],
        anomalies=["No separate anomaly detector is defined; review recorded events and tracks."],
        limitations=["Fictional synthetic scenario and simplified deterministic motion model.", "Confidence is a heuristic index, not statistically validated."],
        confidence_interpretation=f"The backend heuristic confidence value is {m.confidence:g}; it is not a probability or statistical confidence interval.",
        key_considerations=["Interpret findings only within the configured scenario and assumptions."],
        further_investigation=["Inspect entity tracks and event times in the dashboard."],
    )
