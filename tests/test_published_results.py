"""The published metrics should be reproducible without models or network access."""

import csv
import json
from pathlib import Path

import pytest

from scripts.dependency_report import score, summary

ROOT = Path(__file__).resolve().parents[1] / "benchmarks"


def read_rows(name):
    with (ROOT / "results" / (name + ".csv")).open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


@pytest.mark.parametrize("stage", ["before", "revised"])
def test_published_totals(stage):
    cases = read_rows(stage + "-cases")
    groups = read_rows(stage)
    assert len(cases) == 96 and len(groups) == 8
    for row in cases:
        for key, value in row.items():
            if value in ("True", "False"):
                row[key] = value == "True"
        row["elapsed_ms"] = float(row["elapsed_ms"])
        row["chat_tokens"] = int(row["chat_tokens"])
    for group in groups:
        subset = [
            r
            for r in cases
            if all(r[k] == group[k] for k in ("assignments", "k", "mode"))
        ]
        assert sorted(int(r["case"]) for r in subset) == list(range(1, 13))
        for key, value in summary(subset).items():
            assert float(group[key]) == value


@pytest.mark.parametrize(
    "trace,stage,collection,number",
    [
        ("bristol-before", "before", "original", "1"),
        ("bristol", "revised", "original", "1"),
        ("retry", "revised", "changed", "11"),
    ],
)
def test_published_examples(trace, stage, collection, number):
    t = json.loads((ROOT / "traces" / (trace + ".json")).read_text())
    selected = [
        r
        for r in read_rows(stage + "-cases")
        if r["case"] == number and r["assignments"] == collection and r["k"] == "2"
    ]
    assert len(selected) == 2
    for row in selected:
        case = dict(
            ids=[int(row["first_id"]) - 1, int(row["second_id"]) - 1],
            question=t["settings"]["question"],
            link="Bristol" if collection == "original" else "Lagoon",
            value="4" if collection == "original" else "80",
        )
        assert case["question"] == row["question"]
        mode = row["mode"]
        for key, value in score(case, t[mode], mode).items():
            assert str(value) == row[key]
