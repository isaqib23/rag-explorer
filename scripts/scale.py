"""Prepare the matched Wikipedia collections and run an isolated local benchmark server."""

import hashlib
import json
import os
import random
from pathlib import Path

import uvicorn

ROOT = Path(".local/scale")
# SQuAD 2.0, Rajpurkar et al. CC BY-SA 4.0. See README for data attribution.
DIGESTS = {
    "dev": "80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8",
    "train": "68dcfbb971bd3e96d5b46c7177b16c1a4e7d4bdef19fb204502738552dede002",
}
# Article, paragraph, question offsets in the pinned development file.
# Each pair asks two independent questions with short, agreed-upon answers.
PAIRS = [
    ((20, 3, 3), (23, 0, 1)),
    ((2, 0, 0), (12, 2, 2)),
    ((0, 0, 0), (32, 0, 0)),
    ((6, 0, 2), (6, 19, 2)),
    ((10, 1, 8), (10, 4, 10)),
    ((15, 6, 2), (15, 22, 1)),
    ((20, 9, 1), (20, 13, 3)),
    ((27, 30, 0), (34, 30, 4)),
    ((4, 21, 0), (29, 4, 2)),
    ((28, 2, 1), (28, 9, 3)),
    ((2, 6, 1), (12, 23, 0)),
    ((17, 0, 4), (17, 1, 6)),
]


def read(split):
    data = (ROOT / f"{split}-v2.0.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != DIGESTS[split]:
        raise ValueError(f"Check the SQuAD {split} download")
    return json.loads(data)["data"]


def prepare():
    rng = random.Random(8723)
    dev = read("dev")
    targets = {(a, p) for pair in PAIRS for a, p, _ in pair}
    required, others = [], []
    seen = set()
    for source, articles in [("dev", dev), ("train", read("train"))]:
        for a, article in enumerate(articles):
            title = article["title"].replace("_", " ")
            for p, paragraph in enumerate(article["paragraphs"]):
                body = " ".join(paragraph["context"].split())
                text = f"{title} — {body}"
                if (
                    not 30 <= len(body.split()) <= 120
                    or len(text) > 830
                    or body in seen
                ):
                    continue
                seen.add(body)
                item = (source, a, p, title, text)
                if source == "dev" and (a, p) in targets:
                    required.append(item)
                else:
                    others.append(item)
    assert len(required) == len(targets) == 24
    rng.shuffle(others)
    cases = []
    for number, pair in enumerate(PAIRS, 1):
        parts = []
        for a, p, q in pair:
            item = dev[a]["paragraphs"][p]["qas"][q]
            answers = {x["text"] for x in item["answers"]}
            assert len(answers) == 1 and not item["is_impossible"]
            parts.append(
                dict(
                    id=item["id"],
                    question=item["question"].strip(),
                    answer=answers.pop(),
                    gold={},
                )
            )
        cases.append(
            dict(
                number=number,
                question=" ".join(part["question"] for part in parts),
                parts=parts,
            )
        )
    for count in (120, 10000):
        rows = required + others[: count - len(required)]
        rng.shuffle(rows)
        assert len(rows) == count
        ids = {(r[1], r[2]): i for i, r in enumerate(rows) if r[0] == "dev"}
        for case, pair in zip(cases, PAIRS, strict=True):
            for part, (a, p, _) in zip(case["parts"], pair, strict=True):
                i = ids[a, p]
                assert part["answer"] in rows[i][-1]
                part["gold"][count] = i
        folder = ROOT / str(count)
        folder.mkdir(exist_ok=True)
        passages = [r[-1] for r in rows]
        text = "\n\n".join(passages)
        assert (
            len(text.encode()) <= 10 * 1024**2
            and max(len(t.split()) for t in passages) <= 160
        )
        (folder / "Wikipedia.txt").write_text(text, encoding="utf-8")
        print(
            count,
            "passages",
            len(set(r[3] for r in rows)),
            "articles",
            len(text.split()),
            "words",
            flush=True,
        )
    (ROOT / "cases.json").write_text(json.dumps(cases, indent=2), encoding="utf-8")


if __name__ == "__main__":
    prepare()
    os.environ.update(
        RAG_DB=str(ROOT / "benchmark.sqlite"),
        DATABASE_URL="",
        GROQ_API_KEY="",
        OLLAMA_URL="http://127.0.0.1:11434",
        CHAT_MODEL="qwen2.5:7b",
        EMBED_MODEL="all-minilm",
    )
    # Raise only this private server's corpus budget. Keep the normal app unchanged.
    from backend import ingest

    ingest.MAX_CHARS = 8_000_000
    ingest.MAX_CHUNKS = 10000
    uvicorn.run("backend.main:app", host="127.0.0.1", port=18792, access_log=False)
