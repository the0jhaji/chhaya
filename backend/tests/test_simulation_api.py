from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_list_and_get_scenarios() -> None:
    listing = client.get("/api/scenarios")
    assert listing.status_code == 200
    payload = listing.json()
    ids = {item["id"] for item in payload}
    assert ids == {"amber-ridge-relay", "lumen-caldera-watch", "vela-chain-survey"}
    assert all(item["fictional"] is True for item in payload)
    assert all(item["entity_count"] >= 1 for item in payload)

    detail = client.get("/api/scenarios/lumen-caldera-watch")
    assert detail.status_code == 200
    body = detail.json()
    assert body["category"] == "observation"
    assert body["metadata"]["fictional"] is True
    assert len(body["entities"]) == 3


def test_unknown_scenario_is_404() -> None:
    response = client.get("/api/scenarios/not-a-scenario")
    assert response.status_code == 404
    assert response.json()["detail"]["error"] == "scenario_not_found"


def test_run_fetch_and_status() -> None:
    response = client.post(
        "/api/simulation/run",
        json={"scenario_id": "vela-chain-survey", "seed": 7},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["execution"]["status"] == "completed"
    assert body["configuration"]["seed"] == 7
    assert body["configuration"]["step_count"] == 6
    assert len(body["snapshots"]) == 7
    assert body["metrics"]["total_distance_m"] > 0
    assert body["metadata"]["fictional"] is True

    simulation_id = body["simulation_id"]
    fetched = client.get(f"/api/simulation/{simulation_id}")
    assert fetched.status_code == 200
    assert fetched.json()["simulation_id"] == simulation_id
    assert fetched.json()["snapshots"] == body["snapshots"]

    status = client.get(f"/api/simulation/{simulation_id}/status")
    assert status.status_code == 200
    assert status.json()["status"] == "completed"
    assert status.json()["snapshot_count"] == 7


def test_repeated_runs_are_deterministic() -> None:
    payload = {"scenario_id": "amber-ridge-relay", "seed": 4, "duration_seconds": 180, "step_seconds": 90}
    first = client.post("/api/simulation/run", json=payload)
    second = client.post("/api/simulation/run", json=payload)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["simulation_id"] != second.json()["simulation_id"]
    assert first.json()["snapshots"] == second.json()["snapshots"]
    assert first.json()["metrics"] == second.json()["metrics"]
    assert first.json()["events"] == second.json()["events"]


def test_unknown_simulation_is_404() -> None:
    missing = client.get("/api/simulation/missing-run")
    assert missing.status_code == 404
    assert missing.json()["detail"]["error"] == "simulation_not_found"
    status = client.get("/api/simulation/missing-run/status")
    assert status.status_code == 404
    assert status.json()["detail"]["error"] == "simulation_not_found"


def test_invalid_run_requests() -> None:
    unknown = client.post("/api/simulation/run", json={"scenario_id": "missing-scenario"})
    assert unknown.status_code == 404
    assert unknown.json()["detail"]["error"] == "scenario_not_found"

    timing = client.post(
        "/api/simulation/run",
        json={"scenario_id": "vela-chain-survey", "duration_seconds": 100, "step_seconds": 30},
    )
    assert timing.status_code == 422
    assert timing.json()["detail"]["error"] == "invalid_simulation_config"

    negative_seed = client.post(
        "/api/simulation/run",
        json={"scenario_id": "vela-chain-survey", "seed": -1},
    )
    assert negative_seed.status_code == 422

    missing_field = client.post("/api/simulation/run", json={})
    assert missing_field.status_code == 422


def test_phase1_routes_remain() -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    status = client.get("/api/status")
    assert status.status_code == 200
    assert status.json()["phase"] == "1-foundation"
