import pytest
from datetime import datetime, timezone, timedelta
from app.chhaya_engine import route as R


DELHI_JAIPUR = [
    {"lat": 28.6139, "lon": 77.2090},  # Delhi
    {"lat": 26.9124, "lon": 75.7873},  # Jaipur
]


def test_speed_changes_time_offsets():
    total_dist, pts_60 = R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=60.0)
    _, pts_120 = R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=120.0)

    assert len(pts_60) == len(pts_120)
    assert len(pts_60) >= 2
    # At index 0 offset is 0
    assert pts_60[0]["offset_s"] == 0.0
    assert pts_120[0]["offset_s"] == 0.0

    # At the end point (Jaipur), 120 km/h should take half the time of 60 km/h
    end_60 = pts_60[-1]["offset_s"]
    end_120 = pts_120[-1]["offset_s"]
    assert end_60 > 0
    assert pytest.approx(end_120 * 2.0, rel=1e-3) == end_60


def test_input_validation():
    # Less than 2 waypoints
    with pytest.raises(ValueError, match="at least 2 waypoints"):
        R.sample_route_polyline([{"lat": 28.61, "lon": 77.20}], speed_kmh=60.0)

    # Invalid speed
    with pytest.raises(ValueError, match="Speed must be between"):
        R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=5.0)

    with pytest.raises(ValueError, match="Speed must be between"):
        R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=150.0)

    # Route exceeding 1500 km (Delhi to London or Tokyo)
    far_route = [
        {"lat": 28.6139, "lon": 77.2090},  # Delhi
        {"lat": 51.5074, "lon": -0.1278},  # London (~6700 km)
    ]
    with pytest.raises(ValueError, match="exceeds 1500 km"):
        R.sample_route_polyline(far_route, speed_kmh=60.0)


def test_zero_windows_gives_score_zero():
    dep = datetime(2026, 11, 27, 0, 0, 0, tzinfo=timezone.utc)
    _, pts = R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=60.0)
    windows_by_point = [[] for _ in pts]
    weights = {"HIGH": 1.0, "MEDIUM": 0.5, "LOW": 0.1, "EMISSION": 0.5}

    res = R.compute_departure_exposure(dep, pts, windows_by_point, weights, emitting=False)
    assert res["score"] == 0.0
    for p in res["points"]:
        assert p["exposure"] == 0.0
        assert p["risk"] == "QUIET"


def test_all_high_windows_gives_100():
    dep = datetime(2026, 11, 27, 0, 0, 0, tzinfo=timezone.utc)
    _, pts = R.sample_route_polyline(DELHI_JAIPUR, speed_kmh=60.0)
    weights = {"HIGH": 1.0, "MEDIUM": 0.5, "LOW": 0.1, "EMISSION": 0.5}

    # Window covering all departure and transit times
    huge_win = {
        "satellite": "MockSat",
        "sensor": "SAR",
        "start_dt": dep - timedelta(days=1),
        "end_dt": dep + timedelta(days=2),
        "uncertainty_s": 0,
        "risk": "HIGH",
        "reason_code": "sar_all_weather",
        "advisory": {"label": "Radar-effective window", "text": "SAR pass"},
    }
    windows_by_point = [[huge_win] for _ in pts]

    res = R.compute_departure_exposure(dep, pts, windows_by_point, weights, emitting=False)
    assert res["score"] == 100.0
    for p in res["points"]:
        assert p["exposure"] == 1.0
        assert p["risk"] == "HIGH"


def test_best_le_depart_now_baseline(monkeypatch):
    # Mock network calls to run purely offline
    monkeypatch.setattr(R, "fetch_cloud", lambda lat, lon: ({}, "MOCK_CLOUD"))
    monkeypatch.setattr(R, "load_catalog", lambda: [
        {"name": "MockSAR", "norad_id": 99999, "sensor": "SAR", "max_offnadir_deg": 35, "confidence": "Estimated"}
    ])
    monkeypatch.setattr(R, "fetch_tle", lambda norad_id: (
        {"name": "MOCKSAR", "l1": "1 99999U 20001A   26331.00000000  .00000000  00000-0  50000-4 0  9991",
         "l2": "2 99999  98.1818 221.7231 0001432  90.2312 269.9123 14.59123456 12345"},
        "CACHED",
    ))

    t0_mock = R.ts.utc(2026, 11, 27, 4, 0, 0)
    out = R.plan_route_exposure(
        DELHI_JAIPUR,
        speed_kmh=60.0,
        search_hours=4.0,
        step_min=30,
        emitting=False,
        t0=t0_mock,
    )

    assert out["best"]["score"] <= out["baselines"]["depart_now"]
    assert len(out["candidates"]) == 9  # 4 hours * 2 steps/hr + 1 (0 to 240 mins)
    assert out["baselines"]["depart_now"] == out["candidates"][0]["score"]
    assert out["route_summary"]["total_distance_km"] > 0
    assert out["route_summary"]["sample_point_count"] <= 12


def test_deterministic_for_fixed_input(monkeypatch):
    monkeypatch.setattr(R, "fetch_cloud", lambda lat, lon: ({}, "MOCK_CLOUD"))
    monkeypatch.setattr(R, "load_catalog", lambda: [
        {"name": "MockSAR", "norad_id": 99999, "sensor": "SAR", "max_offnadir_deg": 35, "confidence": "Estimated"}
    ])
    monkeypatch.setattr(R, "fetch_tle", lambda norad_id: (
        {"name": "MOCKSAR", "l1": "1 99999U 20001A   26331.00000000  .00000000  00000-0  50000-4 0  9991",
         "l2": "2 99999  98.1818 221.7231 0001432  90.2312 269.9123 14.59123456 12345"},
        "CACHED",
    ))
    t0_mock = R.ts.utc(2026, 11, 27, 4, 0, 0)

    out1 = R.plan_route_exposure(DELHI_JAIPUR, speed_kmh=60.0, search_hours=2.0, step_min=30, t0=t0_mock)
    out2 = R.plan_route_exposure(DELHI_JAIPUR, speed_kmh=60.0, search_hours=2.0, step_min=30, t0=t0_mock)

    assert out1["best"]["score"] == out2["best"]["score"]
    assert out1["best"]["depart_utc"] == out2["best"]["depart_utc"]
    assert [c["score"] for c in out1["candidates"]] == [c["score"] for c in out2["candidates"]]


def test_meaningful_false_path(monkeypatch):
    # When zero satellites are visible, score is 0.0 at all times, so improvement is 0.0 (< 5.0)
    monkeypatch.setattr(R, "fetch_cloud", lambda lat, lon: ({}, "MOCK_CLOUD"))
    monkeypatch.setattr(R, "load_catalog", lambda: [])

    t0_mock = R.ts.utc(2026, 11, 27, 4, 0, 0)
    out = R.plan_route_exposure(DELHI_JAIPUR, speed_kmh=60.0, search_hours=2.0, step_min=30, t0=t0_mock)

    assert out["meaningful"] is False
    assert "barely changes" in out["note"]
    assert out["improvement_vs_now"] == 0.0


def test_route_endpoint(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app

    monkeypatch.setattr(R, "fetch_cloud", lambda lat, lon: ({}, "MOCK_CLOUD"))
    monkeypatch.setattr(R, "load_catalog", lambda: [])

    client = TestClient(app)
    # Valid route
    res = client.post("/chhaya/route", json={
        "waypoints": DELHI_JAIPUR,
        "speed_kmh": 60,
        "search_hours": 2,
        "step_min": 30,
        "emitting": False,
    })
    assert res.status_code == 200
    data = res.json()
    assert "best" in data
    assert "candidates" in data
    assert "baselines" in data

    # Exceeding distance limit (>1500km)
    res_err = client.post("/chhaya/route", json={
        "waypoints": [{"lat": 28.6139, "lon": 77.2090}, {"lat": 51.5074, "lon": -0.1278}],
        "speed_kmh": 60,
    })
    assert res_err.status_code == 400
    assert "1500 km" in res_err.json()["detail"]
