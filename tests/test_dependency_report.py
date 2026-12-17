from scripts.dependency_report import score


def test_dependent_lookup_and_citation_scoring():
    case = dict(
        ids=[0, 1], question="When does Summit arrive?", link="Milan", value="11"
    )
    first = dict(kind="step", tool="hybrid", detail="Summit", hits=[0, 2])
    second = dict(kind="step", tool="hybrid", detail="Milan delivery", hits=[1])
    end = dict(
        kind="done",
        detail="Answered",
        searches=2,
        points=[dict(id=0, text="Milan"), dict(id=1, text="11 days")],
        elapsed=1200,
        usage=dict(input=45, output=5),
    )
    lane = dict(events=[first, second, end])
    assert score(case, lane, "agentic")["complete_via_clue"]

    # Seeing both facts before the follow-up cannot establish dependency.
    first["hits"] = [0, 1]
    result = score(case, lane, "agentic")
    assert result["complete"] and not result["found_via_clue"]

    first["hits"] = [0, 2]
    end["points"][1]["id"] = 2
    result = score(case, lane, "agentic")
    assert result["found_via_clue"] and not result["complete"]

    end["points"] = []
    assert score(case, lane, "agentic")["abstained"]
    end["kind"] = "error"
    result = score(case, lane, "agentic")
    assert result["error"] and not result["abstained"]
