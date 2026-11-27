from app.chhaya_engine.passes import min_elevation_deg
from app.chhaya_engine.score import classify, exposure_score
from app.chhaya_engine.grounding import check_brief

RULES = {"optical": {"min_sun_alt_deg": 5, "cloud_high_below": 30, "cloud_low_above": 70}}

def test_min_elevation_is_between_0_and_90():
    assert 0 <= min_elevation_deg(600, 30) <= 90
    assert min_elevation_deg(600, 90) == 0.0

def test_sar_ignores_weather():
    assert classify("SAR", -30, 100, RULES)[0] == "HIGH"

def test_optical_night_and_cloud():
    assert classify("OPTICAL", -10, 0, RULES)[0] == "LOW"
    assert classify("OPTICAL", 40, 90, RULES)[0] == "LOW"
    assert classify("OPTICAL", 40, 10, RULES)[0] == "HIGH"

def test_score_bounds():
    assert exposure_score([0.0] * 60) == 0.0
    assert exposure_score([1.0] * 60) == 100.0

def test_grounding_flags_invented_numbers():
    assert check_brief("Score is 42", '{"score": 42}')["grounded"]
    assert not check_brief("Score is 99", '{"score": 42}')["grounded"]

def test_positions_endpoint_get_and_post():
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app)
    res_get = client.get("/chhaya/positions?hours=1&step_s=600")
    assert res_get.status_code == 200
    data_get = res_get.json()
    assert "satellites" in data_get
    assert len(data_get["satellites"]) > 0
    first_sat = data_get["satellites"][0]
    assert "track" in first_sat
    assert len(first_sat["track"]) == 6
    assert len(first_sat["track"][0]) == 4  # [iso, lat, lon, alt_m]

    res_post = client.post("/chhaya/positions", json={"hours": 1, "step_s": 600})
    assert res_post.status_code == 200
    data_post = res_post.json()
    assert len(data_post["satellites"]) == len(data_get["satellites"])

from app.chhaya_engine.impact import impact
from app.chhaya_engine.qa import answer

SAMPLE = {
    "generated_utc": "2026-11-27T00:00:00Z", "hours": 72, "exposure_score": 12.5,
    "quiet_hours": 30.0,
    "next_quiet_window": {"start_utc": "2026-11-27T10:00:00Z", "end_utc": "2026-11-27T14:00:00Z"},
    "next_high_exposure_utc": "2026-11-27T05:00:00Z",
    "windows": [
        {"satellite": "A", "sensor": "OPTICAL", "risk": "HIGH", "uncertainty_s": 0,
         "start_utc": "2026-11-27T05:00:00Z", "end_utc": "2026-11-27T05:05:00Z",
         "advisory": {"label": "Optical-effective window"}},
        {"satellite": "B", "sensor": "OPTICAL", "risk": "LOW", "uncertainty_s": 0,
         "start_utc": "2026-11-27T20:00:00Z", "end_utc": "2026-11-27T20:05:00Z",
         "advisory": {"label": "Optical blind (night)"}},
        {"satellite": "C", "sensor": "SAR", "risk": "HIGH", "uncertainty_s": 0,
         "start_utc": "2026-11-27T06:00:00Z", "end_utc": "2026-11-27T06:05:00Z",
         "advisory": {"label": "Radar-effective window"}},
    ],
}

def test_impact_counts():
    i = impact(SAMPLE)
    assert i["optical_passes"] == 2 and i["optical_usable_under_forecast_cloud"] == 1
    assert i["sar_passes"] == 1 and i["rf_sensing_passes"] == 0

def test_qa_time_and_quiet():
    SAMPLE["impact"] = impact(SAMPLE)
    assert "Optical-effective" in answer("am I exposed at 05:02 UTC?", SAMPLE)["answer"]
    assert answer("next quiet window", SAMPLE)["intent"] == "quiet"
    assert "no modelled" in answer("exposed at 12:00?", SAMPLE)["answer"]

def test_endpoints_ask_and_reported_pattern():
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app)
    
    # /chhaya/reported-pattern
    res_pat = client.get("/chhaya/reported-pattern")
    assert res_pat.status_code == 200
    pat_data = res_pat.json()
    assert "items" in pat_data
    assert len(pat_data["items"]) > 0

    # /chhaya/ask
    SAMPLE["impact"] = impact(SAMPLE)
    res_ask = client.post("/chhaya/ask", json={"question": "how many passes?", "result": SAMPLE})
    assert res_ask.status_code == 200
    ask_data = res_ask.json()
    assert ask_data["intent"] == "count"




import json
from app.chhaya_engine import brief as B

R = {
    "generated_utc": "2026-11-27T00:00:00Z", "hours": 72, "exposure_score": 12.5,
    "next_quiet_window": {"start_utc": "2026-11-27T10:00:00Z", "end_utc": "2026-11-27T14:00:00Z"},
    "next_high_exposure_utc": "2026-11-27T05:00:00Z",
    "impact": {"optical_passes": 2},
    "freshness": {"tles": [{"satellite": "A", "tle_age_days": 1.2, "source": "LIVE"}],
                  "cloud_source": "LIVE"},
    "windows": [{"satellite": "A", "sensor": "OPTICAL", "risk": "HIGH",
                 "start_utc": "2026-11-27T05:00:00Z", "end_utc": "2026-11-27T05:05:00Z",
                 "uncertainty_s": 0, "spec_confidence": "Estimated",
                 "advisory": {"label": "Optical-effective window"}}],
}

def test_check_flags_invented_numbers():
    facts = json.dumps(B.compact_facts(R))
    assert B.check("Score is 12.5", facts)["grounded"]
    assert not B.check("Score is 99", facts)["grounded"]

def test_no_key_uses_template(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    out = B.make_brief(R)
    assert out["source"] == "template" and out["fallback_reason"] == "no_api_key"

def test_grounded_llm_answer_is_used(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(B, "_call_groq", lambda *a, **k: "Exposure score is 12.5 over 72 hours.")
    assert B.make_brief(R)["source"] == "llm"

def test_ungrounded_answer_falls_back(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(B, "_call_groq", lambda *a, **k: "Exposure score is 99.")
    out = B.make_brief(R)
    assert out["source"] == "template" and out["attempts"] == 2

def test_brief_endpoint(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    res = client.post("/chhaya/brief", json={"result": R})
    assert res.status_code == 200
    data = res.json()
    assert data["source"] == "template"
    assert data["fallback_reason"] == "no_api_key"
