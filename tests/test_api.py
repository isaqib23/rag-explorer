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


def test_groq_contract(api, monkeypatch):
    import json

    import httpx

    client, data = api
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setenv("INPUT_PER_MILLION", "1")
    monkeypatch.setenv("OUTPUT_PER_MILLION", "2")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-20b")
    calls = []

    def completion(url, *, json, headers, timeout):
        assert url == "https://api.groq.com/openai/v1/chat/completions"
        assert headers["Authorization"] == "Bearer test-key"
        calls.append(json)
        text = (
            '{"supported":[true,false]}'
            if "response_format" in json
            else "One claim. Another. [1]"
        )
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": text}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20},
            },
        )

    monkeypatch.setattr("backend.generation.httpx.post", completion)
    result = client.post(
        "/api/evaluate",
        params={"revision": data["revision"]},
        json={"cases": data["golden"][:1], "groq": True, "k": 2},
    ).json()
    assert len(calls) == 2
    assert result["tokens"] == result["judge_tokens"] == 120
    assert result["cost"] == pytest.approx(280 / 1_000_000)
    assert len(json.loads(calls[0]["messages"][1]["content"])["passages"]) == 2
    assert calls[1]["response_format"]["json_schema"]["strict"]
    assert "test-key" not in str(result)
    assert result["scores"]["faithfulness"] == 0.5


def test_evidence_must_exist(api):
    client, data = api
    response = client.post(
        "/api/evaluate",
        params={"revision": data["revision"]},
        json={
            "cases": [{"question": "Where?", "evidence": ["never in these documents"]}]
        },
    )
    assert response.status_code == 400
    assert "No chunk contains" in response.json()["detail"]


def test_metadata_file_is_rejected_without_logging_private_data(api, caplog):
    import plistlib

    client, data = api
    blob = plistlib.dumps(
        ["private.pdf", "file:///private/path", {}], fmt=plistlib.FMT_BINARY
    )
    response = client.post(
        "/api/documents",
        params={"replace": True, "revision": data["revision"]},
        files={"files": ("private.pdf", blob)},
    )
    assert response.status_code == 400
    assert "Apple metadata" in response.json()["detail"]
    assert "Apple metadata" in caplog.text
    assert "private" not in caplog.text
    assert client.get("/api/index").json()["revision"] == data["revision"]
