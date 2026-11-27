import os
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.chhaya_engine.maneuver import parse_orbital_elements, analyze_maneuvers, get_all_maneuvers
from app.chhaya_engine.spacetrack import SpaceTrackClient

client = TestClient(app)


def test_case_files_endpoint():
    res = client.get("/chhaya/case-files")
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data, list)
    assert len(data) == 3

    years = [item["year"] for item in data]
    assert years == [1995, 1998, 2025]

    item_1998 = next(x for x in data if x["year"] == 1998)
    assert item_1998.get("documented_not_recomputed") is True

    for entry in data:
        assert "title" in entry
        assert "summary" in entry
        assert "items" in entry
        for itm in entry["items"]:
            assert itm["status"] in ("Reported", "Disputed", "Unverified")
            assert len(itm["sources"]) > 0


def test_as_of_historical_forecast():
    res = client.post("/chhaya/exposure", json={
        "lat": 22.4707,
        "lon": 70.0577,
        "hours": 48,
        "as_of": "2025-05-06T00:00:00Z"
    })
    assert res.status_code == 200
    data = res.json()
    assert data["historical"] is True
    assert data["as_of"] == "2025-05-06T00:00:00Z"
    assert "epochs_used" in data
    assert len(data["epochs_used"]) > 0
    assert len(data["windows"]) > 0


def test_spacetrack_no_credentials():
    # Ensure env vars are absent
    orig_user = os.environ.pop("SPACETRACK_USER", None)
    orig_pass = os.environ.pop("SPACETRACK_PASS", None)
    try:
        st = SpaceTrackClient(username=None, password=None)
        res = st.fetch_gp_history(99999, "2025-05-01", "2025-05-05")
        assert res["status"] == "unavailable"
        assert "credentials not configured" in res["reason"]
    finally:
        if orig_user:
            os.environ["SPACETRACK_USER"] = orig_user
        if orig_pass:
            os.environ["SPACETRACK_PASS"] = orig_pass


def test_sindoor_replay_endpoint():
    res = client.get("/chhaya/replay/sindoor?as_of=2025-05-06T00:00:00Z")
    assert res.status_code == 200
    data = res.json()
    assert data["historical"] is True
    assert data["site"]["lat"] == 22.4707
    assert data["site"]["lon"] == 70.0577
    assert "satellites" in data
    assert len(data["satellites"]) > 0

    for s in data["satellites"]:
        assert "effective_windows_before_may7" in s
        assert "effective_windows_after_may7" in s
        assert "mean_duration_before_s" in s
        assert "mean_duration_after_s" in s
        assert isinstance(s["change_detected"], bool)

    assert "summary_note" in data


def test_maneuver_orbital_elements():
    # Sentinel-1A sample line
    l1 = "1 39634U 14016A   25126.12345678  .00000123  00000-0  12345-4 0  9997"
    l2 = "2 39634  98.1812  45.1234 0001234 123.4567 236.5432 14.59200000123456"
    elem = parse_orbital_elements(l1, l2)
    assert 7000.0 < elem["a_km"] < 7150.0
    assert elem["inc_deg"] == 98.1812
    assert elem["ecc"] == 0.000123
    assert elem["n_rev_day"] == 14.592


def test_maneuver_detection_thresholds():
    # Consecutive pair with Delta a >= 1.0 km
    snap1 = {
        "epoch": "2025-05-06T00:00:00Z",
        "l1": "1 39634U 14016A   25126.00000000  .00000123  00000-0  00000-0 0  9991",
        "l2": "2 39634  98.1812  45.1234 0001234 123.4567 236.5432 14.59200000123456",
    }
    # Decreasing mean motion by 0.005 raises semi-major axis by ~1.6 km
    snap2 = {
        "epoch": "2025-05-07T00:00:00Z",
        "l1": "1 39634U 14016A   25127.00000000  .00000123  00000-0  00000-0 0  9992",
        "l2": "2 39634  98.1950  45.1234 0001234 123.4567 236.5432 14.58700000123451",
    }
    analysis = analyze_maneuvers([snap1, snap2])
    assert analysis["snapshots_count"] == 2
    assert analysis["confidence"] == "Estimated"
    assert len(analysis["events"]) >= 1
    ev = analysis["events"][0]
    assert ev["delta_a_km"] > 1.0
    assert ev["delta_inc_deg"] > 0.01


def test_maneuvers_api_endpoint():
    res = client.get("/chhaya/maneuvers")
    assert res.status_code == 200
    data = res.json()
    assert "satellites" in data
    assert "thresholds" in data
    assert data["thresholds"]["delta_a_km"] == 1.0
    assert data["thresholds"]["delta_inc_deg"] == 0.01
