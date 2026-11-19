from fastapi.testclient import TestClient

from klybite import __version__
from klybite.api.main import app


def test_health() -> None:
    res = TestClient(app).get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "version": __version__}
