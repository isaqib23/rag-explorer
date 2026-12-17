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


def test_table_first_summary_and_reassigned_examples():
    from statistics import median

    from scripts.table_report import evaluate

    cases = read_rows("table-first-cases")
    groups = read_rows("table-first")
    assert len(cases) == 72 and len(groups) == 9
    for row in cases:
        for key, value in row.items():
            if value in ("True", "False"):
                row[key] = value == "True"
        row["elapsed_ms"] = float(row["elapsed_ms"])
        row["chat_tokens"] = int(row["chat_tokens"])
        assert int(row["inspected"]) <= 4
        if row["case"] == "2":
            changed = row["assignments"] == "changed"
            file = "summit-changed.json" if changed else "summit.json"
            trace = json.loads((ROOT / "traces" / file).read_text())
            case = dict(
                ids=[int(row["first_id"]) - 1, int(row["second_id"]) - 1],
                question=row["question"],
                link="Dublin" if changed else "Milan",
                value="13" if changed else "11",
            )
            for key, value in evaluate(case, trace, row["mode"]).items():
                if key == "elapsed_ms":
                    assert value == row[key]
                else:
                    assert str(value) == str(row[key])
    for group in groups:
        subset = [
            r
            for r in cases
            if r["mode"] == group["mode"]
            and group["assignments"] in ("combined", r["assignments"])
        ]
        assert len(subset) == (24 if group["assignments"] == "combined" else 12)
        for key, value in summary(subset).items():
            assert float(group[key]) == value
        for metric in ("lookup_ms", "retrieval_ms"):
            if group["median_" + metric]:
                assert round(median(float(r[metric]) for r in subset), 3) == float(
                    group["median_" + metric]
                )
