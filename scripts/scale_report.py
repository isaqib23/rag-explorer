"""Audit Chrome exports and summarize matched per-search settings."""

import csv
import json
from pathlib import Path
from statistics import mean, median

from scripts.scale import PAIRS, ROOT


def summarize(rows):
    return {
        "runs": len(rows),
        "both_passages": sum(r["evidence"] == 2 for r in rows),
        "both_answers_cited": sum(r["matched"] == 2 for r in rows),
        "cited_parts": sum(r["matched"] for r in rows),
        "abstained": sum(not r["answer"] for r in rows),
        "mean_searches": round(mean(r["searches"] for r in rows), 2),
        "mean_tokens": round(mean(r["tokens"] for r in rows), 1),
        "median_seconds": round(median(r["elapsed_ms"] for r in rows) / 1000, 3),
    }


def save_csv(name, rows):
    with (ROOT / name).open("w", encoding="utf-8", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    cases = json.loads((ROOT / "cases.json").read_text())
    rows = json.loads((ROOT / "results.json").read_text())
    assert len(rows) == 8 * len(PAIRS)
    summary, details = [], []
    for count in [120, 10000]:
        folder = ROOT / str(count)
        texts = (folder / "Wikipedia.txt").read_text().split("\n\n")
        assert len(texts) == count
        revisions = set()
        for k in [1, 3]:
            for mode in ["traditional", "agentic"]:
                group = [
                    r
                    for r in rows
                    if (r["count"], r["k"], r["mode"]) == (count, k, mode)
                ]
                assert [r["case"] for r in group] == list(range(1, len(cases) + 1))
                for r, case in zip(group, cases, strict=True):
                    trace = json.loads((folder / f"q{r['case']}-k{k}.json").read_text())
                    revisions.add(trace["revision"])
                    assert (
                        r["question"]
                        == case["question"]
                        == trace["settings"]["question"]
                    )
                    events = trace[mode]["events"]
                    end = events[-1]
                    assert end["kind"] == "done" and end["cache_hits"] == 0
                    assert any("all-minilm" in e.get("info", "") for e in events)
                    assert end["elapsed"] == r["elapsed_ms"]
                    assert sum(end["usage"].values()) == r["tokens"]
                    searches = [
                        e for e in events if e["kind"] == "step" and e.get("tool")
                    ]
                    assert len(searches) == r["searches"]
                    assert 1 <= len(searches) <= (1 if mode == "traditional" else 3)
                    hits = {i for s in searches for i in s["hits"]}
                    assert all(p["id"] in hits for p in end["points"])
                    refs = case["parts"]
                    gold = [p["gold"][str(count)] for p in refs]
                    assert all(
                        p["answer"] in texts[i] for p, i in zip(refs, gold, strict=True)
                    )
                    assert (
                        0
                        <= r["matched"]
                        <= r["evidence"]
                        == len(hits.intersection(gold))
                    )
                    details.append(
                        dict(
                            **r,
                            reference_1=refs[0]["answer"],
                            reference_2=refs[1]["answer"],
                            reference_ids=" / ".join(p["id"] for p in refs),
                            gold_chunks=" / ".join(str(i + 1) for i in gold),
                            retrieved=" | ".join(
                                ", ".join(str(i + 1) for i in s["hits"])
                                for s in searches
                            ),
                            cited=" / ".join(str(p["id"] + 1) for p in end["points"]),
                        )
                    )
                summary.append(
                    dict(passages=count, k=k, pipeline=mode, **summarize(group))
                )
        assert len(revisions) == 1
    save_csv("summary.csv", summary)
    save_csv("results.csv", details)
    template = Path(__file__).with_suffix(".html").read_text(encoding="utf-8")
    # Even an answer containing a closing script tag must stay plain data.
    data = json.dumps(details).replace("<", "\\u003c")
    (ROOT / "comparison.html").write_text(
        template.replace("DATA_HERE", data), encoding="utf-8"
    )
    for row in summary:
        print(*row.values())


if __name__ == "__main__":
    main()
