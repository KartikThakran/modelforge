import os
import uuid
import secrets
import psycopg
import pytest
from fastapi.testclient import TestClient
from engine import score, cache
import numpy as np
from main import app
from worker import batch
from seed import initialize


@pytest.fixture
def client(monkeypatch):
    schema = "test_" + uuid.uuid4().hex
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as c:
        c.execute(f"create schema {schema}")
        monkeypatch.setenv(
            "DATABASE_URL",
            os.environ["DATABASE_URL"] + "?options=-csearch_path%3D" + schema,
        )
        isolated = cache.from_url(
            os.environ["REDIS_URL"].rsplit("/", 1)[0] + "/15", decode_responses=True
        )
        monkeypatch.setattr("engine.cache", isolated)
        monkeypatch.setattr("main.cache", isolated)
        try:
            with TestClient(app) as api:
                initialize()
                yield api
        finally:
            c.execute(f"drop schema {schema} cascade")


def test_math():
    a = dict(kind="logistic", weights=[1, -2], bias=3)
    assert score(a, np.array([[3, 3]]))[0] == 0.5
    a["kind"] = "linear"
    assert score(a, np.array([[2, 3]]))[0] == -1


def test_platform(client):
    c = client
    assert c.get("/api/health").json()["setup"]
    assert c.get("/api/dashboard").status_code in (401, 403)
    creds = dict(email="admin@example.org", password=secrets.token_hex())

    def auth(path, body):
        r = c.post("/api/" + path, json=body)
        assert r.is_success, r.text
        c.headers["Authorization"] = "Bearer " + r.json()["token"]

    auth("register", creds)
    assert c.post("/api/register", json=creds).status_code == 409
    assert c.get("/api/dashboard").json()["user"]["role"] == "admin"
    auth("register", {**creds, "email": "view@example.org"})
    assert c.get("/api/users").status_code == 403
    assert c.post("/api/deploy/credit-risk/1").status_code == 403
    auth("login", creds)
    uid = c.get("/api/users").json()[1]["id"]
    assert c.put(f"/api/users/{uid}/engineer").is_success
    assert (
        c.get("/api/models/credit-risk/1/export").json()["artifact"]["kind"]
        == "logistic"
    )
    spec = dict(
        artifact=dict(kind="linear", features=["x"], weights=[2], bias=1),
        baseline=[[x] for x in range(25)],
    )
    data = dict(**spec, slug="unit-model", description="fixture")
    assert c.post("/api/models", json={**data, "baseline": [[1]]}).status_code == 422
    assert c.post("/api/models", json=data).status_code == 201
    assert c.post("/api/models", json=data).status_code == 409
    assert c.post("/api/predict/unit-model", json=[3]).status_code == 409
    assert c.post("/api/deploy/unit-model/1").is_success
    assert c.post("/api/predict/unit-model", json=[3, 4]).status_code == 422
    for _ in range(2):
        assert c.post("/api/predict/unit-model", json=[3]).json()["prediction"] == 7
    assert c.get("/api/dashboard").json()["history"][0]["cached"]
    job = c.post("/api/batch/unit-model", json=[[2], [3]]).json()
    spec["artifact"]["bias"] = 10
    assert c.post("/api/models/unit-model/versions", json=spec).status_code == 201
    assert c.post("/api/deploy/unit-model/2").is_success
    assert batch()
    assert c.get("/api/jobs/" + str(job["id"])).json()["result"] == [5, 7]
    assert c.post("/api/predict/unit-model", json=[3]).json()["prediction"] == 16
    assert c.post("/api/deploy/unit-model/rollback").json()["v"] == 1
    assert c.post("/api/deploy/unit-model/stop").is_success
    report = c.post("/api/drift/credit-risk")
    assert report.is_success and report.json()["result"]["evidently"], report.text[:500]
    assert c.get("/openapi.json").is_success and c.get("/docs").is_success
    assert "forge_http" in c.get("/metrics").text
    assert c.post("/api/logout").is_success
    assert c.get("/api/dashboard").status_code == 401
