"""Small exact index. All ranking signals remain available for inspection."""

import hashlib
import logging
import os
import re
from collections import Counter, OrderedDict
from threading import Lock
from typing import Literal

import httpx
import numpy as np
from pydantic import BaseModel, Field, model_validator

from .ingest import split
from .lookup import Lookup
from .retrieval import contextual, retrieve
from .step_limits import remaining


class Config(BaseModel):
    strategy: Literal["sections", "window", "semantic"] = "sections"
    contextual: bool = False
    size: int = Field(default=64, ge=8, le=256)
    overlap: int = Field(default=12, ge=0)
    model: Literal["all-minilm", "embeddinggemma", "local-tfidf"] = "all-minilm"

    @model_validator(mode="after")
    def valid(self):
        if self.overlap >= self.size:
            raise ValueError("Overlap must be smaller than chunk size.")
        return self


class Search(BaseModel):
    path: Literal["direct", "graph", "multi", "corrective", "agent", "split"] = "direct"
    minimum: float = Field(default=0, ge=0, le=1)
    tag: str = ""
    since: str = ""
    source: str = ""
    rewrite: bool = False
    parent: bool = False
    rerank: bool | Literal["cross"] = False
    mask: bool = False
    local: bool = False
    k: int = Field(default=5, ge=1, le=20)
    method: Literal["cosine", "bm25", "hybrid"] = "cosine"


logger = logging.getLogger("uvicorn.error")


def _embed_batch(client, model, texts):
    response = client.post(
        "/api/embed", json={"model": model, "input": texts, "truncate": False}
    )
    if response.status_code == 400 and "context length" in response.text.lower():
        # Isolate an oversized passage without dropping other rows or reordering them.
        if len(texts) > 1:
            mid = len(texts) // 2
            return _embed_batch(client, model, texts[:mid]) + _embed_batch(
                client, model, texts[mid:]
            )
        text = texts[0]
        if len(text) < 2:
            response.raise_for_status()
        # Prefer the nearest central word break. Also handle unspaced text.
        mid = len(text) // 2
        breaks = [
            i
            for i in range(max(1, mid // 2), min(len(text), mid + mid // 2))
            if text[i].isspace()
        ]
        cut = min(breaks, key=lambda i: abs(mid - i), default=mid)
        parts = [text[:cut].strip(), text[cut:].strip()]
        if not all(parts):
            response.raise_for_status()
        logger.info(
            "Splitting oversized %s input for embedding (%d characters)",
            model,
            len(text),
        )
        # Keep one vector per displayed chunk. Weight by text length and normalize
        # once in Index.encode so nested splits preserve both halves' contributions.
        rows = _embed_batch(client, model, parts)
        return [np.average(rows, axis=0, weights=[len(part) for part in parts])]

    response.raise_for_status()
    values = response.json()["embeddings"]
    if not isinstance(values, list) or len(values) != len(texts):
        raise ValueError
    return values


def embed(texts, model):
    endpoint = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
    vectors = []
    try:
        with httpx.Client(
            base_url=endpoint, timeout=remaining(60), trust_env=False
        ) as client:
            for i in range(0, len(texts), 32):
                vectors.extend(_embed_batch(client, model, texts[i : i + 32]))
        matrix = np.asarray(vectors, dtype=np.float32)
        if matrix.ndim != 2 or not np.isfinite(matrix).all() or not matrix.shape[1]:
            raise ValueError
        return matrix
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        if status == 404:
            raise ValueError(
                f"Ollama cannot find {model}. Run ollama pull {model}."
            ) from exc
        raise ValueError(
            f"Ollama rejected an embedding request (HTTP {status}). Check the Ollama service logs."
        ) from exc
    except httpx.TimeoutException as exc:
        raise ValueError(
            "Ollama timed out while embedding. Retry after the model loads."
        ) from exc
    except httpx.HTTPError as exc:
        raise ValueError(
            "Cannot reach Ollama. Start ollama serve or select TF-IDF in Pipeline settings."
        ) from exc
    except (ValueError, KeyError, TypeError) as exc:
        raise ValueError(f"Ollama returned invalid vectors for {model}.") from exc


STOP = set(
    "a an are as at be by can do does for from how in is it of on or that the this to what when where which why with".split()
)


def tokens(text):
    return Counter(t for t in re.findall(r"\w+", text.casefold()) if t not in STOP)


def normalize(matrix):
    return matrix / np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-12)


def project(matrix):
    # Three principal directions via deterministic subspace iteration.
    x = matrix - matrix.mean(axis=0)
    axes = np.random.default_rng(42).normal(size=(x.shape[1], 3)).astype(np.float32)
    for _ in range(18):
        axes = np.linalg.qr(x.T @ (x @ axes))[0]
    xy = x @ axes
    return xy, axes


class RetrievalCache:
    """One bounded, in-memory result cache per immutable workspace index."""

    def __init__(self):
        self.entries = OrderedDict()
        self.lock = Lock()

    def get(self, key):
        with self.lock:
            if key not in self.entries:
                return None
            self.entries.move_to_end(key)
            hits, scores = self.entries[key]
            return list(hits), dict(scores)

    def put(self, key, hits, scores):
        with self.lock:
            self.entries[key] = (tuple(hits), dict(scores))
            self.entries.move_to_end(key)
            if len(self.entries) > 128:
                self.entries.popitem(last=False)


class Index:
    def __init__(self, docs, config, snapshot=None, previous=None, progress=None):
        self.docs, self.config = docs, config
        self.retrieval_cache = RetrievalCache()

        def sentences(rows):
            if config.model != "local-tfidf":
                return normalize(embed(rows, config.model))
            # Lexical fallback uses the same feature space per sentence.
            matrix = np.zeros((len(rows), 512), dtype=np.float32)
            for i, text in enumerate(rows):
                for term, n in tokens(text).items():
                    matrix[
                        i, int(hashlib.sha256(term.encode()).hexdigest(), 16) % 512
                    ] += n
            return normalize(matrix)

        self.chunks = (
            snapshot[0]
            if snapshot
            else split(docs, config.size, config.overlap, config.strategy, sentences)
        )
        self.lookup = Lookup(docs, self.chunks)
        texts = (
            contextual(self.chunks)
            if config.contextual
            else [c.text for c in self.chunks]
        )
        self.terms = [tokens(t) for t in texts]
        self.df = Counter(term for row in self.terms for term in row)
        self.lengths = np.array([sum(row.values()) for row in self.terms])
        self.matrix = np.zeros((0, 0))
        self.reused = 0
        if texts:
            if snapshot:
                self.matrix = snapshot[1]
            elif config.model == "local-tfidf":
                self.matrix = self.encode(texts)
            else:
                cache = {}
                if previous and previous.config.model == config.model:
                    cache = {
                        t: v
                        for t, v in zip(previous.inputs, previous.matrix, strict=True)
                    }
                self.reused = sum(t in cache for t in texts)
                missing = list(dict.fromkeys(t for t in texts if t not in cache))
                for start in range(0, len(missing), 32):
                    if progress:
                        progress(
                            30 + int(60 * start / len(missing)),
                            f"Embedding {start + 1} of {len(missing)} new chunks",
                        )
                    batch = missing[start : start + 32]
                    cache.update(zip(batch, self.encode(batch), strict=True))
                self.matrix = np.array([cache[t] for t in texts], dtype=np.float32)
        self.inputs = texts
        if texts:
            self.xy, self.axes = project(self.matrix)

    def encode(self, texts):
        if self.config.model != "local-tfidf":
            return normalize(embed(texts, self.config.model))
        matrix = np.zeros((len(texts), 2048), dtype=np.float32)
        for i, text in enumerate(texts):
            for term, count in tokens(text).items():
                if term not in self.df:
                    continue
                key = hashlib.blake2s(term.encode(), digest_size=4).digest()
                col = int.from_bytes(key, "little") % matrix.shape[1]
                idf = np.log((len(self.chunks) + 1) / (self.df[term] + 1)) + 1
                matrix[i, col] += (1 + np.log(count)) * idf
        return normalize(matrix)

    def bm25(self, question):
        n = len(self.chunks)
        scores = np.zeros(n)
        penalty = 1.5 * (0.25 + 0.75 * self.lengths / max(self.lengths.mean(), 1))
        for term in tokens(question):
            df = self.df[term]
            if df:
                freq = np.array([row[term] for row in self.terms])
                scores += (
                    np.log(1 + (n - df + 0.5) / (df + 0.5))
                    * freq
                    * 2.5
                    / (freq + penalty)
                )
        return scores

    def rank(self, question, search):
        if not self.chunks:
            raise ValueError("Add documents before querying.")
        if search.path == "split":
            from .decomposition import retrieve_split

            return retrieve_split(self, question, search)
        return retrieve(self, question, search)
