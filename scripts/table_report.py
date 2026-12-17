"""Check the per-lane budgets, then score the table-first Chrome exports."""

import csv
import json
from collections import Counter
from pathlib import Path
from statistics import median

from scripts.dependency_report import score, summary

ROOT = Path(".local/table-first")
MODES = ("traditional", "lookup", "agentic")


def evaluate(case, trace, mode):
    events = trace[mode]["events"]
    steps = [e for e in events if e["kind"] == "step"]
    searches = [e for e in steps if e.get("tool")]
    rows = [e for e in steps if e["title"] == "Exact table lookup"]
    assert len(rows) == int(mode == "lookup")
    if rows:
        assert len(rows[0]["hits"]) <= 1 and not sum(rows[0]["usage"].values())
        assert all(i < 60 for i in rows[0]["hits"])
    limit = {"traditional": 4, "lookup": 3, "agentic": 2}[mode]
    total = sum(len(e["hits"]) for e in rows)
    for e in searches:
        candidates = e.get("candidates", e["hits"])
        assert set(e["hits"]) <= set(candidates) and len(candidates) <= limit
        assert e["cache"] == "off"
        if mode != "agentic":
            assert e["tool"] == "hybrid"
        if mode == "lookup":
            assert all(i >= 60 for i in candidates)
        total += len(candidates)
    assert total <= 4
    return dict(
        position=trace["order"].index(mode) + 1,
        search_tools=" / ".join(e["tool"] for e in searches),
        lookup_ms=rows[0]["lookup_ms"] if rows else "",
        inspected=total,
        retrieval_ms=events[-1]["retrieval_ms"],
        **score(case, trace[mode], mode),
    )


def write(name, rows):
    with (ROOT / name).open("w", newline="", encoding="utf-8") as f:
        out = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        out.writeheader()
        out.writerows(rows)


def main():
    data = json.loads((ROOT / "fixture.json").read_text())
    original, changed = data
    assert original["docs"][1] == changed["docs"][1]
    results = []
    revisions = {}
    for world, fixture in enumerate(data):
        chunks = sum(fixture["docs"], [])
        assert len(set(chunks)) == 120 and len(fixture["queries"]) == 12
        for i, case in enumerate(fixture["queries"]):
            previous = original["queries"][i]
            assert previous["question"] == case["question"]
            if world:
                assert (
                    previous["link"] != case["link"]
                    and previous["value"] != case["value"]
                )
            assert [chunks[n] for n in case["ids"]] == [case["first"], case["second"]]
            trace = json.loads((ROOT / f"{world}-{i}-4.json").read_text())
            assert revisions.setdefault(world, trace["revision"]) == trace["revision"]
            s = trace["settings"]
            assert s["question"] == case["question"] and s["tableFirst"]
            assert s["k"] == 4 and s["rounds"] == 2 and s["method"] == "hybrid"
            assert s["model"] == "qwen2.5:7b" and s["step_seconds"] == 60
            assert not (s["split"] or s["source"] or s["cache"] or s["cross_encoder"])
            assert sorted(trace["order"]) == sorted(MODES)
            for mode in MODES:
                results.append(
                    dict(
                        assignments="changed" if world else "original",
                        case=i + 1,
                        question=case["question"],
                        first_fact=case["first"],
                        second_fact=case["second"],
                        first_id=case["ids"][0] + 1,
                        second_id=case["ids"][1] + 1,
                        **evaluate(case, trace, mode),
                    )
                )
    assert revisions[0] != revisions[1]
    groups = []
    for version in ("original", "changed", "combined"):
        for mode in MODES:
            rows = [
                r
                for r in results
                if r["mode"] == mode
                and (version == "combined" or r["assignments"] == version)
            ]
            assert Counter(r["position"] for r in rows) == {
                i: len(rows) // 3 for i in (1, 2, 3)
            }
            groups.append(
                dict(
                    assignments=version,
                    mode=mode,
                    **summary(rows),
                    median_retrieval_ms=round(
                        median(r["retrieval_ms"] for r in rows), 3
                    ),
                    median_lookup_ms=round(median(r["lookup_ms"] for r in rows), 3)
                    if mode == "lookup"
                    else "",
                )
            )
    write("comparison.csv", results)
    write("summary.csv", groups)
    print((ROOT / "summary.csv").read_text())


if __name__ == "__main__":
    main()
