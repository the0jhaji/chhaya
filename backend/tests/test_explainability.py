from app.chhaya_engine.explainability import compute_counterfactuals, get_rule_inputs
from app.chhaya_engine.catalog import load_rules

RULES = {
    "optical": {"min_sun_alt_deg": 5, "cloud_high_below": 30, "cloud_low_above": 70},
    "weights": {"HIGH": 1.0, "MEDIUM": 0.5, "LOW": 0.1, "EMISSION": 0.5},
    "advisories": {
        "optical_clear": {"label": "Clear", "text": "Clear daylight pass."},
        "optical_partial_cloud": {"label": "Partial", "text": "Partial cloud."},
        "optical_cloudy": {"label": "Cloudy", "text": "Heavy forecast cloud."},
        "optical_night": {"label": "Night", "text": "Night pass."},
        "sar_all_weather": {"label": "SAR", "text": "SAR works through cloud."},
        "rf_sensing": {"label": "RF", "text": "RF sensing."},
    },
    "rule_texts": {
        "optical_clear": "Daylight pass (sun altitude >= 5°) with low forecast cloud (< 30%).",
    },
}


def test_counterfactuals_optical_clear():
    cfs = compute_counterfactuals("OPTICAL", "optical_clear", sun_alt=45.0, cloud_pct=10.0, rules=RULES)
    assert len(cfs) >= 3
    conditions = {c["condition"]: c["becomes"] for c in cfs}
    assert any("cloud >= 70%" in k and v == "LOW" for k, v in conditions.items())
    assert any("sun_alt < 5" in k and v == "LOW" for k, v in conditions.items())
    assert any("cloud < 70%" in k and v == "MEDIUM" for k, v in conditions.items())


def test_counterfactuals_optical_partial_cloud():
    cfs = compute_counterfactuals("OPTICAL", "optical_partial_cloud", sun_alt=30.0, cloud_pct=50.0, rules=RULES)
    conditions = {c["condition"]: c["becomes"] for c in cfs}
    assert any("cloud < 30%" in k and v == "HIGH" for k, v in conditions.items())
    assert any("cloud >= 70%" in k and v == "LOW" for k, v in conditions.items())


def test_counterfactuals_optical_cloudy():
    cfs = compute_counterfactuals("OPTICAL", "optical_cloudy", sun_alt=25.0, cloud_pct=85.0, rules=RULES)
    conditions = {c["condition"]: c["becomes"] for c in cfs}
    assert any("cloud < 30%" in k and v == "HIGH" for k, v in conditions.items())


def test_counterfactuals_optical_night():
    cfs = compute_counterfactuals("OPTICAL", "optical_night", sun_alt=-15.0, cloud_pct=0.0, rules=RULES)
    conditions = {c["condition"]: c["becomes"] for c in cfs}
    assert any("sun_alt >= 5" in k and "cloud < 30%" in k and v == "HIGH" for k, v in conditions.items())


def test_counterfactuals_sar_and_rf():
    sar_cfs = compute_counterfactuals("SAR", "sar_all_weather", sun_alt=-10.0, cloud_pct=95.0, rules=RULES)
    assert any("SAR penetrates" in c["becomes"] or "invariant" in c["becomes"] for c in sar_cfs)

    rf_cfs = compute_counterfactuals("RF", "rf_sensing", sun_alt=20.0, cloud_pct=10.0, rules=RULES)
    assert any(c["becomes"] == "QUIET" for c in rf_cfs)


def test_rule_inputs():
    inp = get_rule_inputs("OPTICAL", 25.5, 12.0, RULES, el_min=15.0)
    assert inp["min_sun_alt_deg"] == 5
    assert inp["cloud_high_below"] == 30
    assert inp["cloud_low_above"] == 70
    assert inp["sun_alt_deg"] == 25.5
    assert inp["cloud_pct"] == 12.0
    assert inp["min_elevation_deg"] == 15.0


def test_exposure_endpoint_has_explainability_fields(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    # Delhi coordinates
    res = client.post("/chhaya/exposure", json={"lat": 28.6139, "lon": 77.2090, "hours": 24, "emitting": False})
    assert res.status_code == 200
    data = res.json()
    assert "windows" in data
    assert len(data["windows"]) > 0

    required_fields = [
        "peak_utc",
        "peak_elevation_deg",
        "duration_s",
        "sun_alt_deg",
        "cloud_pct",
        "min_elevation_deg",
        "slant_range_km",
        "gsd_eff_m",
        "rule_text",
        "rule_inputs",
        "would_change_if",
    ]

    for w in data["windows"]:
        for f in required_fields:
            assert f in w, f"Missing explainability field '{f}' in window {w['satellite']}"
        assert isinstance(w["peak_utc"], str)
        assert isinstance(w["peak_elevation_deg"], (int, float))
        assert isinstance(w["duration_s"], int)
        assert isinstance(w["slant_range_km"], (int, float))
        assert isinstance(w["rule_text"], str)
        assert len(w["rule_text"]) > 0
        assert isinstance(w["would_change_if"], list)
        assert len(w["would_change_if"]) > 0
