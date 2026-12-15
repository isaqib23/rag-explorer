import pytest

from backend.agent import Comparison, Run
from backend.decomposition import Assessment, assess, split_question
from backend.index import Config, Index
from backend.ingest import read_document


@pytest.fixture
def idx():
    return Index(
        [
            read_document(
                "guide.txt", b"Orchid ships from Tokyo.\n\nParis delivery takes 4 days."
            )
        ],
        Config(model="local-tfidf"),
    )


def test_original_question_splits_without_planner():
    assert split_question(
        "How does RAG reduce hallucinations, and what does MRR measure?", None
    ) == ["How does RAG reduce hallucinations", "what does MRR measure"]
    assert split_question(
        "Which colors are red and blue?",
        lambda *a: {"parts": ["Which colors are red and blue?"]},
    ) == ["Which colors are red and blue?"]


def test_direct_parts_and_scope(idx, monkeypatch):
    def model(system, data, **kwargs):
        assert len(data["passages"]) == 2
        return {"points": [{"text": "Orchid ships from Tokyo.", "source": 1}]}

    monkeypatch.setattr("backend.agent.chat", model)
    req = Comparison(
        question="Where does Orchid ship from and how many days for Paris delivery?",
        mode="decomposed",
        method="bm25",
        k=1,
    )
    events = list(Run(idx, req).run())
    assert [e["hits"] for e in events if e.get("tool")] == [[0], [1]]
    assert events[-1]["searches"] == 2
    assert not any(e["title"] == "Plan" for e in events)


def test_one_weak_part_routes_to_agent(idx, monkeypatch):
    def model(system, data, **kwargs):
        assert data["weak_queries"] == ["what about Jupiter"]
        assert len(data["passages"]) == 1
        return {
            "goals": ["Jupiter"],
            "tool": "bm25",
            "query": "Jupiter",
            "complete": False,
        }

    monkeypatch.setattr("backend.agent.chat", model)
    req = Comparison(
        question="Where does Orchid ship from and what about Jupiter?",
        mode="decomposed",
        method="bm25",
        k=1,
        rounds=1,
    )
    events = list(Run(idx, req).run())
    assert any(e["title"] == "Plan" for e in events)
    assert events[-1]["searches"] == 3 and not events[-1]["points"]


def test_coverage_and_faithfulness_are_separate(idx, monkeypatch):
    monkeypatch.setenv("CHAT_MODEL", "test")

    def judge(system, data, **kwargs):
        if isinstance(data, dict):
            assert "citation" not in data
            return {"statement": 1 if "Orchid" in data["question"] else 0}
        assert data[0]["citation"] == "Orchid ships from Tokyo."
        return {"supported": [True]}

    monkeypatch.setattr("backend.decomposition.chat", judge)
    req = Assessment(
        model="test",
        parts=["Where does Orchid ship from?", "How long to Paris?"],
        points=[{"text": "Orchid ships from Tokyo.", "id": 0}],
    )
    assert assess(idx, req) == dict(
        covered=[True, False], supported=[True], matches=[1, 0]
    )
    req.points[0].id = 10
    with pytest.raises(ValueError):
        assess(idx, req)
    req.points = []
    assert assess(idx, req) == dict(covered=[False, False], supported=[])
