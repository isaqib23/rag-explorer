"""Exact CSV lookups are scoped to a single immutable index."""

import pytest

from backend.agent import Comparison, Run
from backend.index import Config, Index
from backend.ingest import read_document


def collection(
    rows, text="Tokyo delivery takes 3 days.\n\nParis delivery takes 7 days.", **opts
):
    return Index(
        [
            read_document("routes.csv", ("Product,Depot\n" + rows).encode()),
            read_document("guide.txt", text.encode()),
        ],
        Config(model="local-tfidf", **opts),
    )


def lookup(idx, question, **opts):
    request = Comparison(mode="lookup", question=question, **opts)
    return list(Run(idx, request).run())


def test_table_first_trace_budget_and_cache(monkeypatch):
    idx = collection("A-1,Paris\nA-12,Tokyo")
    calls = []

    def answer(system, payload, **kwargs):
        calls.append(payload)
        assert [p["text"] for p in payload["passages"].values()] == [
            "Product: A-12 | Depot: Tokyo",
            "Tokyo delivery takes 3 days.",
        ]
        return {
            "points": [
                {"text": "A-12 ships from Tokyo.", "source": 1},
                {"text": "Tokyo delivery takes 3 days.", "source": 2},
            ]
        }

    monkeypatch.setattr("backend.agent.chat", answer)
    for cache in ("miss", "hit"):
        events = lookup(
            idx, "Where does a-12 ship from and how long does it take?", k=4, cache=True
        )
        row, search, _ = [
            e for e in events if e["kind"] == "step" and e["title"] != "Embed query"
        ]
        assert row["hits"] == [1] and row["usage"]["input"] == 0
        assert search["detail"] == "Tokyo Depot" and search["cache"] == cache
        assert len(search["candidates"]) <= 3 and search["hits"] == [2]
        assert events[-1]["searches"] == 1
        assert [p["id"] for p in events[-1]["points"]] == [1, 2]
    assert len(calls) == 2


@pytest.mark.parametrize(
    "rows,question",
    [
        ("Opal,Tokyo", "What about Opaline?"),
        ("A-1,Tokyo", "What about A-12?"),
        ("Opal,Tokyo\nOpal,Paris", "Opal?"),
        ("Opal,Tokyo\nAmber,Paris", "Opal or Amber?"),
        ("Opal,", "Opal?"),
    ],
)
def test_ambiguous_or_missing_key_stops_without_search(monkeypatch, rows, question):
    monkeypatch.setattr(
        "backend.agent.chat", lambda *_a, **_k: pytest.fail("unexpected chat")
    )
    events = lookup(collection(rows), question)
    assert not events[-1]["points"] and events[-1]["searches"] == 0


def test_unlinked_passage_or_lost_citation_is_withheld(monkeypatch):
    monkeypatch.setattr(
        "backend.agent.chat", lambda *_a, **_k: pytest.fail("unexpected chat")
    )
    events = lookup(collection("Opal,Tokyo", "TokyoEast depot takes 2 days."), "Opal?")
    assert not events[-1]["points"] and events[-1]["searches"] == 1
    monkeypatch.setattr(
        "backend.agent.chat",
        lambda *_a, **_k: {"points": [{"text": "Tokyo", "source": 1}]},
    )
    assert not lookup(collection("Opal,Tokyo"), "Opal?")[-1]["points"]


def test_scope_and_reassignment():
    idx = collection("Blue Sky,Tokyo")
    with pytest.raises(ValueError):
        lookup(idx, "Blue Sky?", source="guide.txt")
    assert idx.lookup.match("Where is Blue Sky?")[0].value == "Tokyo"
    assert collection("Blue Sky,Paris").lookup.match("Blue Sky?")[0].value == "Paris"
    assert not collection("Opal,Tokyo", strategy="window").lookup.valid
