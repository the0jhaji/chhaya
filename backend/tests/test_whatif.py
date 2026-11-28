import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.chhaya_engine.whatif import simulate_whatif

client = TestClient(app)


def test_whatif_delta_0_equals_baseline():
    """Requirement: delta 0 equals baseline."""
    res = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=24,
        satellite_name="Sentinel-2A",
        delta_a_km=0.0,
    )
    assert res["diff"]["score_delta"] == 0.0
    assert res["diff"]["quiet_hours_delta"] == 0.0
    assert res["diff"]["windows_added"] == 0
    assert res["diff"]["windows_removed"] == 0
    assert res["diff"]["windows_shifted_s"] == 0.0
    assert res["diff"]["risk_class_changes"] == 0
    assert "Hypothetical" in res["labels"]
    assert len(res["assumptions"]) > 0


def test_whatif_positive_delta_drifts_later():
    """Requirement: positive delta increases orbital period (windows drift later)."""
    res = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=72,
        satellite_name="Sentinel-1A",
        delta_a_km=5.0,
    )
    # Median shift for matched windows must be positive (drift later in time)
    assert res["diff"]["windows_shifted_s"] > 0, f"Expected positive shift, got {res['diff']['windows_shifted_s']}"
    assert res["scenario"]["a_new_km"] > res["scenario"]["a_orig_km"]


def test_whatif_deterministic_identical_output():
    """Requirement: the same input gives identical output."""
    res1 = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=24,
        satellite_name="Sentinel-1A",
        delta_a_km=5.0,
        reach_km=400.0,
    )
    res2 = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=24,
        satellite_name="Sentinel-1A",
        delta_a_km=5.0,
        reach_km=400.0,
    )
    assert res1["diff"] == res2["diff"]
    assert res1["scenario"]["exposure_score"] == res2["scenario"]["exposure_score"]
    assert len(res1["scenario"]["windows"]) == len(res2["scenario"]["windows"])


def test_whatif_invalid_input_rejected():
    """Requirement: invalid input is rejected."""
    # 1. delta_a_km > 50 -> 422 Unprocessable Entity
    resp = client.post("/chhaya/whatif", json={
        "lat": 28.6139,
        "lon": 77.2090,
        "satellite": "Sentinel-2A",
        "delta_a_km": 100.0,
    })
    assert resp.status_code in (400, 422)

    # 2. delta_a_km < -50
    resp = client.post("/chhaya/whatif", json={
        "lat": 28.6139,
        "lon": 77.2090,
        "satellite": "Sentinel-2A",
        "delta_a_km": -60.0,
    })
    assert resp.status_code in (400, 422)

    # 3. Unknown satellite -> 400
    resp = client.post("/chhaya/whatif", json={
        "lat": 28.6139,
        "lon": 77.2090,
        "satellite": "NonExistentSatellite-99",
        "delta_a_km": 5.0,
    })
    assert resp.status_code == 400

    # 4. reach_km out of bounds for Gaofen-11 (bounds 100..400) -> 400
    resp = client.post("/chhaya/whatif", json={
        "lat": 28.6139,
        "lon": 77.2090,
        "satellite": "Gaofen-11 (from public reporting)",
        "delta_a_km": 0.0,
        "reach_km": 5000.0,
    })
    assert resp.status_code == 400


def test_whatif_reach_override_changes_window_count():
    """Requirement: reach override changes the window count."""
    # Sentinel-1A default reach is 400 km, valid range [160, 800]
    res_low = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=72,
        satellite_name="Sentinel-1A",
        delta_a_km=0.0,
        reach_km=180.0,
    )
    res_high = simulate_whatif(
        lat=28.6139,
        lon=77.2090,
        hours=72,
        satellite_name="Sentinel-1A",
        delta_a_km=0.0,
        reach_km=600.0,
    )
    wins_low = len(res_low["scenario"]["target_windows"])
    wins_high = len(res_high["scenario"]["target_windows"])
    assert wins_high > wins_low, f"Expected higher reach to have more windows: high={wins_high}, low={wins_low}"
