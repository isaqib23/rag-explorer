import pytest
from fastapi.testclient import TestClient

from backend.evaluation import metrics
from backend.generation import faithfulness
from backend.main import app


@pytest.fixture()
def api(monkeypatch):
    monkeypatch.setenv("EMBED_MODEL", "local-tfidf")
    monkeypatch.setenv("GROQ_API_KEY", "")
    with TestClient(app) as client:
        yield client, client.get("/api/index").json()


def test_sample(api):
    client, data = api
    args = {"revision": data["revision"]}
    result = client.post(
        "/api/evaluate", params=args, json={"cases": data["golden"]}
    ).json()
    assert result["scores"]["hit"] >= 0.75
    assert result["scores"]["faithfulness"] == 1
    query = {"question": data["golden"][0]["question"]}
    run = client.post("/api/query", params=args, json=query).json()
    assert run["answer"] == data["chunks"][run["hits"][0]]["text"] + " [1]"
    assert (
        client.post("/api/query", params=args, json={**query, "groq": True}).status_code
        == 400
    )


def test_replace_and_stale_index(api):
    client, data = api
    args = {"revision": data["revision"], "replace": True}
    assert (
        client.post(
            "/api/documents", params=args, files={"files": ("bad.pdf", b"oops")}
        ).status_code
        == 400
    )
    updated = client.post(
        "/api/documents", params=args, files={"files": ("test.txt", b"Mars is red.")}
    ).json()
    assert updated["sources"] == ["test.txt"]
    assert client.get("/api/vector/0", params=args).status_code == 409
    assert (
        len(
            client.get("/api/vector/0", params={"revision": updated["revision"]}).json()
        )
        == 2048
    )


def test_metrics():
    assert metrics([3, 1, 2], {1, 4}, 3) == {
        "hit": 1,
        "mrr": 0.5,
        "precision": 1 / 3,
        "recall": 0.5,
    }
    assert metrics([], {1}, 5)["mrr"] == 0
    assert faithfulness("unsupported", ["source"], False) == 0


def test_judge(monkeypatch):
    monkeypatch.setattr(
        "backend.generation.groq", lambda *_: '{"supported":[true,false,true]}'
    )
    assert faithfulness("answer", ["source"], True) == pytest.approx(2 / 3)
