from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_api_status_endpoint() -> None:
    response = client.get("/api/status")
    assert response.status_code == 200
    assert response.json()["phase"] == "1-foundation"
