import json

from fastapi.testclient import TestClient

from ai.context import prepare_context
from ai.schemas import Briefing
from ai.service import AdvisoryService, fallback_briefing
from app.main import app
from app.services.simulation_service import get_simulation_service
from simulation.models import SimulationRunRequest


class FakeCompletions:
    def __init__(self, content): self.content = content
    def create(self, **kwargs):
        self.kwargs = kwargs
        return type("Response", (), {"choices": [type("Choice", (), {"message": type("Message", (), {"content": self.content})()})()]})()


class FakeClient:
    def __init__(self, content): self.chat = type("Chat", (), {"completions": FakeCompletions(content)})()


def completed_run():
    return get_simulation_service().run(SimulationRunRequest(scenario_id="vela-chain-survey"))


def test_context_grounded_and_bounded():
    result = completed_run()
    context = prepare_context(result)
    assert context["scenario"]["fictional"] is True
    assert context["metrics"] == result.metrics.model_dump()
    assert len(context["snapshots"]) <= 12
    assert context["events"] == [event.model_dump() for event in result.events]


def test_schema_defaults_missing_fields():
    parsed = Briefing.model_validate({"executive_summary": "Supported."})
    assert parsed.key_observations == []


def test_invalid_llm_json_falls_back_for_briefing():
    result = completed_run()
    service = AdvisoryService(api_key="test", client=FakeClient("not json"))
    assert service.briefing(result).executive_summary.startswith("Synthetic run")


def test_missing_key_briefing_fallback_and_question_error():
    result = completed_run()
    service = AdvisoryService(api_key="", client=FakeClient("{}"))
    assert service.briefing(result).limitations
    try:
        service.answer(result, "What happened?")
        assert False
    except Exception as exc:
        assert "GROQ_API_KEY" in str(exc)


def test_mocked_response_validation():
    result = completed_run()
    content = json.dumps({"executive_summary": "A supported summary."})
    briefing = AdvisoryService(api_key="test", client=FakeClient(content)).briefing(result)
    assert briefing.executive_summary == "A supported summary."


def test_advisory_endpoints_ground_in_completed_run():
    client = TestClient(app)
    result = completed_run()
    from app.api import routes
    original = routes._advisory
    routes._advisory = AdvisoryService(api_key="")
    try:
        response = client.post(f"/api/advisory/{result.simulation_id}/briefing")
        assert response.status_code == 200
        assert "Synthetic run" in response.json()["executive_summary"]
        missing = client.post("/api/advisory/no-such-run/briefing")
        assert missing.status_code == 404
        no_key_question = client.post(f"/api/advisory/{result.simulation_id}/question", json={"question": "Explain this run"})
        assert no_key_question.status_code == 503
        invalid = client.post(f"/api/advisory/{result.simulation_id}/question", json={"question": ""})
        assert invalid.status_code == 422
    finally:
        routes._advisory = original
