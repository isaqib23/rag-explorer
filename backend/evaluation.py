from statistics import mean
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from .generation import billing, faithfulness, generate
from .index import Search
from .retrieval import passages

Phrase = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]


class Case(BaseModel):
    question: Phrase
    evidence: list[Phrase] = Field(min_length=1, max_length=20)


class Evaluation(Search):
    cases: list[Case] = Field(min_length=1, max_length=50)
    groq: bool = False


GOLD = [
    Case(
        question="How does RAG reduce hallucinations?",
        evidence=["reduces hallucinations", "to reduce hallucinations"],
    ),
    Case(
        question="Why use overlap between chunks?", evidence=["chunk overlap repeats"]
    ),
    Case(
        question="How is cosine similarity calculated?",
        evidence=["cosine similarity measures", "cosine similarity equals"],
    ),
    Case(question="What does MRR measure?", evidence=["mean reciprocal rank"]),
    Case(
        question="How are keyword and vector results combined?",
        evidence=["hybrid retrieval combines", "reciprocal rank fusion adds"],
    ),
    Case(question="How do I index a scanned PDF?", evidence=["scanned pdfs"]),
    Case(question="What is a text embedding?", evidence=["an embedding is"]),
    Case(
        question="How do I check answer faithfulness?",
        evidence=["faithfulness measures", "to evaluate faithfulness"],
    ),
]


def metrics(hits, relevant, k):
    ranks = [n for n, i in enumerate(hits[:k], 1) if i in relevant]
    return dict(
        hit=float(bool(ranks)),
        mrr=1 / ranks[0] if ranks else 0,
        precision=len(ranks) / k,
        recall=len(ranks) / len(relevant),
    )


def evaluate(index, request, progress=None):
    rows = []
    for case in request.cases:
        relevant = set()
        for phrase in case.evidence:
            match = {
                c.id for c in index.chunks if phrase.casefold() in c.text.casefold()
            }
            if not match:
                raise ValueError(
                    f"No chunk contains “{phrase}”. Update the evidence labels or chunk settings."
                )
            relevant |= match
        rows.append(dict(question=case.question, relevant=sorted(relevant)))
    judge_tokens = 0
    total_tokens = 0
    cost = 0
    for j, row in enumerate(rows):
        if progress:
            progress(j)
        question = row["question"]
        hits = index.rank(question, request)["hits"]
        context = passages(index, hits, request.parent)
        usage = {}
        answer, payload = generate(
            question, context, request.groq, request.local, request.mask, usage
        )
        total_tokens += usage.get("input", 0) + usage.get("output", 0)
        cost += billing(usage, request.groq)
        scores = metrics(hits, row["relevant"], request.k)
        judge = {}
        scores["faithfulness"] = faithfulness(
            answer,
            list(payload["passages"].values()),
            request.groq,
            request.local,
            judge,
        )
        judge_tokens += judge.get("input", 0) + judge.get("output", 0)
        cost += billing(judge, request.groq)
        row.update(scores=scores, hits=hits, answer=answer)
    aggregate = {}
    for key in rows[0]["scores"]:
        values = [row["scores"][key] for row in rows if row["scores"][key] is not None]
        aggregate[key] = mean(values) if values else None
    return dict(
        rows=rows,
        scores=aggregate,
        tokens=total_tokens,
        judge_tokens=judge_tokens,
        cost=cost,
    )
