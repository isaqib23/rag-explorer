import json

import pytest

from backend.agent import Comparison, Run
from backend.index import Config, Index
from backend.ingest import Document, read_document


@pytest.fixture
def index():
    return Index(
        [
            read_document("intro.md", b"Orchid ships to Tokyo."),
            read_document("rates.csv", b"Destination,Cost\nTokyo,80\nLondon,90"),
            Document("https://example.org/", [("Web page", "Orchid ships in April.")]),
        ],
        Config(model="local-tfidf"),
    )


def run(index, monkeypatch, *responses, **options):
    calls = iter(responses)

    def model(system, data, structured, usage, name):
        usage.update(input=12, output=1)
        assert "user@example.org" not in json.dumps(data)
        return next(calls)

    monkeypatch.setattr("backend.agent.chat", model)
    req = Comparison(question="Orchid user@example.org", k=1, **options)
    events = [json.loads(line) for line in Run(index, req).stream()]
    assert events[-1]["kind"] == "done", events
    assert [e["title"] for e in events if e["kind"] == "start"] == [
        e["title"] for e in events if e["kind"] == "step"
    ]
    assert next(calls, None) is None
    return events


plan = dict(goals=["Destination", "Cost"], tool="bm25", query="Orchid", source=1)
draft = dict(points=[dict(text="Orchid ships to Tokyo.", source=1)])


def test_single_pass(index, monkeypatch):
    events = run(index, monkeypatch, draft, mode="traditional", method="bm25")
    assert events[-1]["searches"] == 1
    assert events[-1]["usage"] == dict(input=12, output=1)
    assert events[-1]["points"][0]["id"] == 0


def test_plans_routes_and_verifies(index, monkeypatch):
    events = run(
        index,
        monkeypatch,
        plan,
        dict(complete=False, missing="Cost", tool="tables", query="Tokyo"),
        dict(complete=False, missing="Month", tool="web", query="Orchid"),
        dict(complete=True),
        dict(
            points=[
                dict(text="Tokyo costs 80.", source=2),
                dict(text="Orchid ships in April.", source=3),
            ]
        ),
        dict(supported=[True, True]),
        mode="agentic",
    )
    assert [e["tool"] for e in events if "tool" in e] == ["bm25", "tables", "web"]
    assert events[-1]["usage"]["input"] == 72
    assert [p["id"] for p in events[-1]["points"]] == [1, 3]


def test_replan_on_unverified_claim(index, monkeypatch):
    events = run(
        index,
        monkeypatch,
        plan,
        dict(complete=True),
        draft,
        dict(supported=[False]),
        dict(tool="graph", query="Tokyo"),
        dict(complete=True),
        draft,
        dict(supported=[True]),
        mode="agentic",
        rounds=2,
    )
    assert events[-1]["searches"] == 2 and events[-1]["points"]
    assert any(e["title"] == "Replan" for e in events)


def test_stop_on_duplicates_and_limit(index, monkeypatch):
    duplicate = run(
        index, monkeypatch, plan, dict(plan, complete=False), mode="agentic"
    )
    assert "repeating" in duplicate[-1]["detail"] and duplicate[-1]["searches"] == 1
    limit = run(
        index, monkeypatch, plan, dict(complete=False), mode="agentic", rounds=1
    )
    assert "limit" in limit[-1]["detail"] and not limit[-1]["points"]
    failed = run(
        index,
        monkeypatch,
        plan,
        dict(complete=True),
        draft,
        dict(supported=["yes"]),
        mode="agentic",
        rounds=1,
    )
    assert not failed[-1]["points"]


def test_agent_cannot_escape_scope(index, monkeypatch):
    events = run(
        index,
        monkeypatch,
        dict(plan, tool="web", source=3),
        dict(complete=False),
        mode="agentic",
        source="intro.md",
        rounds=1,
    )
    search = next(e for e in events if "tool" in e)
    assert search["tool"] == "hybrid" and search["hits"] == [0]
    with pytest.raises(ValueError):
        Run(index, Comparison(mode="agentic", question="test", source="unknown"))


def test_stopping_stream_does_not_schedule_more_work(index, monkeypatch):
    def fail(*args, **kwargs):
        pytest.fail("model called after cancellation")

    monkeypatch.setattr("backend.agent.chat", fail)
    stream = Run(index, Comparison(mode="agentic", question="test")).stream()
    assert json.loads(next(stream))["kind"] == "start"
    stream.close()
