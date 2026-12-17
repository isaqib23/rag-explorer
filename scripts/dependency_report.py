"""Score the two-link synthetic study directly from Chrome trace exports."""

import csv
import json
import re
from pathlib import Path
from statistics import mean, median

ROOT = Path(".local/dependency")


def contains(text, value):
    return bool(re.search(rf"(?<!\w){re.escape(value)}(?!\w)", text, re.I))


def score(case, lane, mode):
    """Separate retrieval, use of a new clue, and cited end-to-end success."""
    events = lane["events"]
    end = events[-1]
    assert end["kind"] in ("done", "error")
    error = end["kind"] == "error"
    searches = [e for e in events if e.get("tool") and e["kind"] == "step"]
    assert len(searches) == end["searches"]
    assert (
        (0 if error or mode == "lookup" else 1)
        <= len(searches)
        <= (2 if mode == "agentic" else 1)
    )
    first, second = case["ids"]
    key = case["link"]
    assert not contains(case["question"], key)
    steps = searches
    if mode == "lookup":
        lookup = [
            e
            for e in events
            if e["kind"] == "step" and e["title"] == "Exact table lookup"
        ]
        assert len(lookup) == 1
        # The key comes from the question. The linked value is an output of
        # the lookup, never an input to it. Count the row separately from search.
        steps = [dict(lookup[0], detail=case["question"]), *searches]
    initial = steps[0] if steps else {"detail": "", "hits": []}
    follow = steps[1] if len(steps) > 1 else None
    hits = {i for s in steps for i in s["hits"]}
    both = first in hits and second in hits
    used = bool(
        follow
        and first in initial["hits"]
        and second not in initial["hits"]
        and not contains(initial["detail"], key)
        and contains(follow["detail"], key)
    )
    reached = used and second in follow["hits"]
    points = [] if error else end["points"]
    assert all(p["id"] in hits for p in points)
    cites_key = any(p["id"] == first and contains(p["text"], key) for p in points)
    cites_value = any(
        p["id"] == second and contains(p["text"], case["value"]) for p in points
    )
    complete = (
        cites_key and cites_value and all(p["id"] in (first, second) for p in points)
    )
    return dict(
        mode=mode,
        first_query=initial["detail"],
        second_query=follow["detail"] if follow else "",
        first_hits=" / ".join(str(i + 1) for i in initial["hits"]),
        second_hits=" / ".join(str(i + 1) for i in follow["hits"]) if follow else "",
        used_new_clue=used,
        found_via_clue=reached,
        both_passages=both,
        complete=complete,
        complete_via_clue=reached and complete,
        abstained=not error and not points,
        error=error,
        response=" ".join(f"{p['text']} [#{p['id'] + 1}]" for p in points),
        outcome=end["detail"],
        searches=len(searches),
        elapsed_ms=end["elapsed"],
        chat_tokens=end["usage"]["input"] + end["usage"]["output"],
    )


def summary(group):
    metrics = (
        "both_passages",
        "used_new_clue",
        "found_via_clue",
        "complete",
        "complete_via_clue",
        "abstained",
        "error",
    )
    return dict(
        runs=len(group),
        **{key: sum(r[key] for r in group) for key in metrics},
        median_seconds=round(median(r["elapsed_ms"] for r in group) / 1000, 3),
        mean_tokens=round(mean(r["chat_tokens"] for r in group), 1),
    )


def write_csv(name, rows):
    with (ROOT / name).open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    original, changed = json.loads((ROOT / "fixture.json").read_text())
    assert original["docs"][1] == changed["docs"][1]
    rows = []
    groups = []
    revisions = {}
    for world, k in [(0, 2), (0, 4), (1, 2), (0, 1)]:
        data = (original, changed)[world]
        passages = sum(data["docs"], [])
        batch = []
        for i, case in enumerate(data["queries"]):
            assert [passages[n] for n in case["ids"]] == [case["first"], case["second"]]
            if world:
                prior = original["queries"][i]
                assert prior["question"] == case["question"]
                assert prior["value"] != case["value"] and prior["link"] != case["link"]
            trace = json.loads((ROOT / f"{world}-{i}-{k}.json").read_text())
            # The one-hit follow-up uses a new guest and a fresh index.
            revision_key = (world, k == 1)
            assert (
                revisions.setdefault(revision_key, trace["revision"])
                == trace["revision"]
            )
            settings = trace["settings"]
            assert settings["question"] == case["question"] and settings["k"] == k
            assert settings["rounds"] == 2 and settings["method"] == "hybrid"
            for mode in ("traditional", "agentic"):
                batch.append(
                    dict(
                        assignments="changed" if world else "original",
                        case=i + 1,
                        k=k,
                        domain=case["domain"],
                        question=case["question"],
                        first_fact=case["first"],
                        second_fact=case["second"],
                        first_id=case["ids"][0] + 1,
                        second_id=case["ids"][1] + 1,
                        **score(case, trace[mode], mode),
                    )
                )
        rows.extend(batch)
        for mode in ("traditional", "agentic"):
            group = [r for r in batch if r["mode"] == mode]
            groups.append(
                dict(
                    assignments=group[0]["assignments"],
                    k=k,
                    mode=mode,
                    **summary(group),
                )
            )
    assert revisions[0, False] != revisions[1, False] and len(rows) == 96
    write_csv("comparison.csv", rows)
    write_csv("summary.csv", groups)
    for metric in ("used_new_clue", "found_via_clue", "complete_via_clue"):
        matched = [
            {
                r["case"]
                for r in rows
                if r["mode"] == "agentic"
                and r["k"] == 2
                and r["assignments"] == version
                and r[metric]
            }
            for version in ("original", "changed")
        ]
        print(metric, "in both versions", sorted(matched[0] & matched[1]))


if __name__ == "__main__":
    main()
