import pytest

from backend.agent import Comparison, Run
from backend.decomposition import Assessment, assess, split_question
from backend.index import Config, Index, Search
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


def test_split_cross_preserves_leaders_and_shared_budget(monkeypatch):
    import numpy as np

    idx = Index(
        [
            read_document(
                "plants.txt",
                b"Orchid blooms.\n\nOrchid roots.\n\nMaple leaves.\n\nMaple sap.",
            ),
            read_document("other.txt", b"Orchid maple"),
        ],
        Config(model="local-tfidf"),
    )
    calls = []

    def score(question, passages):
        calls.append((question, passages))
        return np.array([0.8, 0.9] if "Orchid" in question else [0.1, 0.2])

    monkeypatch.setattr("backend.retrieval.pair_scores", score)
    query = "What about Orchid and what about Maple?"
    opts = Search(path="split", method="bm25", rerank="cross", k=3, source="plants.txt")
    result = idx.rank(query, opts)
    assert result["hits"] == [1, 3, 0]
    assert [row["kept"] for row in result["parts"]] == [[1, 0], [3]]
    assert calls == [
        ("What about Orchid", ["Orchid blooms.", "Orchid roots."]),
        ("what about Maple", ["Maple leaves.", "Maple sap."]),
    ]
    assert result["timings"]["Rerank"] >= 0
    assert result["split_usage"]["input"] == 0
    with pytest.raises(ValueError, match="at least 2"):
        idx.rank(query, opts.model_copy(update={"k": 1}))


def test_split_deduplicates_and_reports_no_match(idx):

    opts = Search(path="split", k=1, method="bm25")
    result = idx.rank("Where is Orchid and what about Tokyo?", opts)
    assert result["hits"] == [0]
    assert [p["kept"] for p in result["parts"]] == [[0], [0]]
    result = idx.rank("Where is Orchid and what about Jupiter?", opts)
    assert result["parts"][1]["kept"] == []
    assert "No match" in result["steps"][-1]


def test_split_single_question_and_usage(idx, monkeypatch):

    def plan(system, data, schema, usage):
        usage.update(input=10, output=4)
        return {"parts": [data["question"]]}

    monkeypatch.setattr("backend.decomposition.chat", plan)
    question = "Where are Orchid and Paris?"
    result = idx.rank(question, Search(path="split"))
    assert result["hits"] == idx.rank(question, Search())["hits"]
    assert result["split_usage"] == {"input": 10, "output": 4}
    assert "parts" not in result
