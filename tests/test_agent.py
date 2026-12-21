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
    req = Comparison(
        question="Which city ships Orchid user@example.org", k=1, **options
    )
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
        dict(supported=[True]),
        dict(complete=True),
        mode="agentic",
    )
    assert [e["tool"] for e in events if "tool" in e] == ["bm25", "tables", "web"]
    assert events[-1]["usage"]["input"] == 84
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
        dict(covered=[True]),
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


def test_table_value_does_not_prove_a_product_origin(index, monkeypatch):
    first = dict(plan, tool="tables", query="Tokyo", source=2)
    events = run(
        index,
        monkeypatch,
        first,
        dict(complete=True),
        dict(complete=True),
        dict(
            points=[
                dict(text="Orchid ships to Tokyo.", source=2),
                dict(text="Tokyo costs 80.", source=1),
            ]
        ),
        dict(supported=[True]),
        dict(complete=True),
        mode="agentic",
    )
    assert [e["tool"] for e in events if "tool" in e] == ["tables", "bm25"]
    assert [p["id"] for p in events[-1]["points"]] == [0, 1]
    wrong = run(
        index,
        monkeypatch,
        first,
        dict(complete=True),
        dict(complete=True),
        dict(points=[dict(text="Orchid ships to Tokyo for 80.", source=1)]),
        rounds=2,
        mode="agentic",
    )
    assert not wrong[-1]["points"]


@pytest.mark.parametrize("complete", [True, False])
def test_repeated_plan_rechecks_the_question_without_searching_again(
    index, monkeypatch, complete
):
    again = dict(complete=False, query="Tokyo", tool="bm25")
    answer = [draft, dict(supported=[True]), dict(covered=[True])] if complete else []
    events = run(
        index,
        monkeypatch,
        plan,
        again,
        again,
        dict(complete=complete),
        *answer,
        mode="agentic",
    )
    assert events[-1]["searches"] == 2
    assert bool(events[-1]["points"]) is complete
    assert any(e["title"] == "Recheck question" for e in events)


def test_repeated_search_cache_is_optional_and_isolated(index, monkeypatch):
    from backend.index import RetrievalCache

    monkeypatch.setattr("backend.agent.chat", lambda *a, **kw: draft)
    request = Comparison(question="Orchid", mode="traditional", cache=True, k=1)

    def compare(**options):
        events = list(Run(index, request.model_copy(update=options)).run())
        return next(e for e in events if e.get("tool")), events[-1]

    cold, original = compare()
    assert cold["cache"] == "miss"
    assert compare(cache=False)[0]["cache"] == "off"
    for change in (
        dict(source="intro.md"),
        dict(method="bm25"),
        dict(k=2),
        dict(question="Tokyo"),
    ):
        assert compare(**change)[0]["cache"] == "miss"
    monkeypatch.setattr(
        index, "encode", lambda *_: pytest.fail("re-embedded a cache hit")
    )
    warm, answer = compare()
    assert warm["cache"] == "hit" and warm["hits"] == cold["hits"]
    assert answer["cache_hits"] == 1 and answer["retrieval_ms"] >= 0
    assert answer["points"] == original["points"]
    cache = RetrievalCache()
    for i in range(129):
        cache.put(i, [i], {})
    assert cache.get(0) is None and cache.get(128) == ([128], {})


def test_cached_results_preserve_confidence_and_empty_hits(index, monkeypatch):
    monkeypatch.setattr("backend.agent.chat", lambda *a, **kw: draft)
    request = Comparison(question="Orchid", mode="decomposed", cache=True, k=1)
    for expected in (0, 1):
        events = list(Run(index, request).run())
        assert events[-1]["cache_hits"] == expected
        assert events[-1]["points"] and not any(e["title"] == "Plan" for e in events)
    empty = Comparison(question="zzzz", mode="traditional", method="bm25", cache=True)
    for expected in (0, 1):
        events = list(Run(index, empty).run())
        assert events[-1]["cache_hits"] == expected and not events[-1]["points"]


def test_slow_step_stops_before_next_search(index, monkeypatch):
    import asyncio
    import time

    from backend.step_limits import remaining

    def slow(*args, **kwargs):
        assert 0 < remaining(60) <= 1
        time.sleep(1.1)
        return plan

    monkeypatch.setattr("backend.agent.chat", slow)

    async def collect():
        run = Run(index, Comparison(mode="agentic", question="Orchid", step_seconds=1))
        events = [json.loads(line) async for line in run.timed_stream()]
        assert [e["kind"] for e in events] == ["start", "error"]
        assert events[-1]["timed_out"] and events[-1]["title"] == "Plan"
        assert events[-1]["searches"] == 0 and remaining(60) == 60

    asyncio.run(collect())


def test_cross_encoder_cached_separately(index, monkeypatch):
    import numpy as np

    monkeypatch.setattr("backend.agent.chat", lambda *a, **kw: draft)
    calls = []

    def score(question, passages):
        calls.append(len(passages))
        return np.full(len(passages), 0.5)

    monkeypatch.setattr("backend.retrieval.pair_scores", score)
    for enabled, status in [(False, "miss"), (True, "miss"), (True, "hit")]:
        req = Comparison(
            question="Orchid",
            mode="traditional",
            cache=True,
            cross_encoder=enabled,
            k=1,
        )
        event = next(e for e in Run(index, req).run() if e.get("tool"))
        assert event["cache"] == status
        assert len(event["hits"]) == 1
        assert bool(event["reranking"]) == (enabled and status == "miss")
    assert calls == [2]


@pytest.mark.parametrize("complete", [True, False, "yes"])
def test_exact_passages_still_need_a_connected_answer(monkeypatch, complete):
    second = "Tokyo" if complete is True else "London"
    texts = ["Orchid ships to Tokyo.", f"{second} delivery takes 3 days."]
    idx = Index(
        [read_document("routes.md", "\n\n".join(texts).encode())],
        Config(model="local-tfidf"),
    )
    events = run(
        idx,
        monkeypatch,
        plan,
        dict(complete=False, tool="bm25", query="delivery"),
        dict(complete=True),
        dict(points=[dict(text=t, source=i) for i, t in enumerate(texts, 1)]),
        dict(complete=complete),
        mode="agentic",
        rounds=2,
    )
    assert bool(events[-1]["points"]) is (complete is True)
    assert any(e.get("info", "").startswith("2 exact passages") for e in events)
    assert events[-1]["title"] == "Check answer"


def test_a_substring_cannot_drop_a_condition(monkeypatch):
    idx = Index(
        [
            read_document(
                "routes.md",
                b"Orchid ships to Tokyo.\n\nOnly in April, Tokyo delivery takes 3 days.",
            )
        ],
        Config(model="local-tfidf"),
    )
    events = run(
        idx,
        monkeypatch,
        plan,
        dict(complete=False, tool="bm25", query="delivery"),
        dict(complete=True),
        dict(
            points=[
                draft["points"][0],
                dict(text="Tokyo delivery takes 3 days.", source=2),
            ]
        ),
        dict(supported=[False]),
        mode="agentic",
        rounds=2,
    )
    assert not events[-1]["points"]
    assert any(e.get("info", "").startswith("1 exact passages") for e in events)


def test_invented_number_cannot_leave_partial_answer(index, monkeypatch):
    events = run(
        index,
        monkeypatch,
        plan,
        dict(complete=True),
        dict(
            points=[draft["points"][0], dict(text="Orchid ships in 42 days.", source=1)]
        ),
        mode="agentic",
        rounds=1,
    )
    assert not events[-1]["points"]


def test_malformed_review_retries_once_and_counts_tokens(index, monkeypatch):
    from backend.generation import InvalidModelJSON

    responses = iter([plan, None, {"complete": False, "query": "Tokyo"}, None])

    def chat(system, data, structured, usage, name):
        result = next(responses)
        usage.update(input=10, output=650 if result is None else 20)
        if result is None:
            raise InvalidModelJSON("Incomplete JSON")
        return result

    monkeypatch.setattr("backend.agent.chat", chat)
    req = Comparison(question="Orchid destination?", mode="agentic", rounds=2)
    events = [json.loads(line) for line in Run(index, req).stream()]
    assert [e["title"] for e in events if e["kind"] == "start"].count(
        "Retry evidence check"
    ) == 1
    assert events[-1]["kind"] == "error" and events[-1]["searches"] == 2
    assert events[-1]["usage"] == {"input": 40, "output": 1340}
    assert all("points" not in e for e in events)


def test_repaired_review_cannot_bypass_verification(index, monkeypatch):
    from backend.generation import InvalidModelJSON

    responses = iter([plan, None, {"complete": True}, draft, {"supported": [False]}])

    def chat(*args, **kwargs):
        result = next(responses)
        if result is None:
            raise InvalidModelJSON("Incomplete JSON")
        return result

    monkeypatch.setattr("backend.agent.chat", chat)
    req = Comparison(question="Orchid destination?", mode="agentic", rounds=1)
    events = list(Run(index, req).run())
    assert events[-1]["searches"] == 1 and not events[-1]["points"]
    assert any(e["title"] == "Verify claims" for e in events)


@pytest.mark.parametrize(
    "outcome",
    [
        "complete",
        "missing",
        "unsupported",
        "incomplete",
        "invalid",
        "short",
        "nonboolean",
        "duplicate",
    ],
)
def test_repair_only_incomplete_drafts_with_existing_evidence(monkeypatch, outcome):
    texts = ["Orchid ships to Tokyo.", "Maple ships to Paris."]
    idx = Index(
        [read_document("routes.md", "\n\n".join(texts).encode())],
        Config(model="local-tfidf"),
    )
    question = "Where does Orchid ship, and where does Maple ship?"
    req = Comparison(question=question, mode="agentic", rounds=1, k=2)
    calls = []

    def model(system, data, structured, usage, name):
        calls.append(data)
        usage.update(input=10, output=3)
        fields = structured["properties"]
        if "goals" in fields:
            # Even a planner that collapsed the goals must trigger a coverage check.
            return dict(goals=["Destinations"], tool="bm25", query="ships")
        if "tool" in fields:
            return dict(complete=True)
        if "supported" in fields:
            return dict(
                supported=[len(data) == 1 or outcome != "unsupported"] * len(data)
            )
        if "statements" in data:
            assert data["question"] == question
            assert len(data["statements"]) == 1
            return dict(complete="false" if outcome == "invalid" else False)
        if "covered" in fields:
            assert data == [
                {
                    "question": "Where does Orchid ship",
                    "answer": "Orchid goes to Tokyo.",
                },
                {"question": "where does Maple ship", "answer": "Maple goes to Paris."},
            ]
            return dict(
                covered={"short": [True], "nonboolean": [True, "yes"]}.get(
                    outcome, [True, outcome == "complete"]
                )
            )
        if data["question"] == question:
            return draft
        assert data["passages"] == calls[2]["passages"]
        assert fields["points"]["maxItems"] == 1
        if "Orchid" in data["question"]:
            return dict(points=[dict(text="Orchid goes to Tokyo.", source=1)])
        assert "Maple" in data["question"]
        if outcome == "duplicate":
            return dict(points=[dict(text="Orchid goes to Tokyo.", source=1)])
        if outcome == "missing":
            return dict(points=[])
        return dict(points=[dict(text="Maple goes to Paris.", source=2)])

    monkeypatch.setattr("backend.agent.chat", model)
    events = list(Run(idx, req).run())
    end = events[-1]
    assert end["searches"] == 1
    assert end["usage"] == {"input": 10 * len(calls), "output": 3 * len(calls)}
    titles = [e["title"] for e in events if e["kind"] == "step"]
    assert titles.count("Redraft part") == (0 if outcome == "invalid" else 2)
    assert titles.count("Check answer") == (
        2 if outcome in ("complete", "incomplete", "short", "nonboolean") else 1
    )
    assert [p["id"] for p in end["points"]] == ([0, 1] if outcome == "complete" else [])


def test_linked_questions_are_not_redrafted_independently():
    from backend.decomposition import independent_parts

    assert not independent_parts("Which team owns Maple, and what is its extension?")


@pytest.mark.parametrize("covered", [[False], [], ["true"], [True, True], None])
def test_bad_single_question_coverage_is_not_approval(index, monkeypatch, covered):
    events = run(
        index,
        monkeypatch,
        plan,
        dict(complete=True),
        draft,
        dict(supported=[True]),
        dict(covered=covered),
        mode="agentic",
        rounds=1,
    )
    assert events[-1]["points"] == []
    assert events[-1]["title"] == "Check answer"


def test_at_most_one_redraft_even_when_another_search_fails_coverage(monkeypatch):
    idx = Index(
        [
            read_document(
                "routes.md", b"Orchid ships to Tokyo.\n\nMaple ships to Paris."
            )
        ],
        Config(model="local-tfidf"),
    )
    req = Comparison(
        question="Where does Orchid ship, and where does Maple ship?",
        mode="agentic",
        rounds=2,
        k=2,
    )
    answers = iter(
        [
            dict(goals=["Orchid", "Maple"], tool="bm25", query="ships"),
            dict(complete=True),
            draft,
            dict(supported=[True]),
            dict(complete=False),
            draft,
            dict(points=[]),
            dict(tool="bm25", query="Maple"),
            dict(complete=True),
            draft,
            dict(supported=[True]),
            dict(complete=False),
        ]
    )
    monkeypatch.setattr("backend.agent.chat", lambda *args, **kwargs: next(answers))
    events = list(Run(idx, req).run())
    assert events[-1]["searches"] == 2 and not events[-1]["points"]
    assert (
        sum(e["kind"] == "step" and e["title"] == "Redraft part" for e in events) == 2
    )
    assert next(answers, None) is None


@pytest.mark.parametrize("approved", [True, False])
def test_incomplete_short_answer_must_reverify_full_citation(
    index, monkeypatch, approved
):
    responses = iter(
        [
            plan,
            dict(complete=True),
            dict(points=[dict(text="Orchid ships.", source=1)]),
            dict(supported=[True]),
            dict(covered=[False]),
            dict(supported=[True]),
            dict(covered=[approved]),
        ]
    )
    checks = []

    def model(system, data, structured, **kwargs):
        if "covered" in structured["properties"]:
            checks.append(data[0]["answer"])
        return next(responses)

    monkeypatch.setattr("backend.agent.chat", model)
    req = Comparison(question="Where does Orchid ship?", mode="agentic", k=1, rounds=1)
    events = list(Run(index, req).run())
    assert checks == ["Orchid ships.", "Orchid ships to Tokyo."]
    assert events[-1]["searches"] == 1
    assert bool(events[-1]["points"]) is approved
