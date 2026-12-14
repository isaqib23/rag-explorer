from statistics import mean
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from .generation import faithfulness, generate
from .index import Search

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


def evaluate(index, request):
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
    for row in rows:
        question = row["question"]
        hits = index.rank(question, request)["hits"]
        passages = [index.chunks[i].text for i in hits]
        answer, _ = generate(question, passages, request.groq)
        scores = metrics(hits, row["relevant"], request.k)
        scores["faithfulness"] = faithfulness(answer, passages, request.groq)
        row.update(scores=scores, hits=hits, answer=answer)
    aggregate = {}
    for key in rows[0]["scores"]:
        values = [row["scores"][key] for row in rows if row["scores"][key] is not None]
        aggregate[key] = mean(values) if values else None
    return dict(rows=rows, scores=aggregate)
