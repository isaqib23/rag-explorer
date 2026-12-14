import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import Annotated
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import StringConstraints

from .evaluation import GOLD, Evaluation, evaluate
from .generation import SYSTEM, generate, model
from .index import Config, Index, Search
from .ingest import MAX_BYTES, read_document
from .pdf import PDFError

load_dotenv()
mutation = Lock()
logger = logging.getLogger("uvicorn.error")


def sample():
    folder = Path(__file__).with_name("sample")
    return [
        read_document(p.name, p.read_bytes())
        for p in sorted(
            folder.glob("*.md"), key=lambda p: (not p.name.startswith("RAG"), p.name)
        )
    ]


def build(docs, config):
    start = time.perf_counter()
    idx = Index(docs, config)
    idx.revision = uuid4().hex
    idx.elapsed = round((time.perf_counter() - start) * 1000, 1)
    return idx


@asynccontextmanager
async def lifespan(app):
    docs = sample()
    try:
        app.state.index = build(
            docs, Config(model=os.getenv("EMBED_MODEL", "all-minilm"))
        )
    except ValueError:
        app.state.index = build(docs, Config(model="local-tfidf"))
    yield


app = FastAPI(title="RAG Explorer", lifespan=lifespan)


@app.exception_handler(ValueError)
async def explain(request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=400)


def current(revision):
    idx = app.state.index
    if revision != idx.revision:
        raise HTTPException(
            409, "The index changed. Reload to view the latest collection."
        )
    return idx


def describe(idx):
    return dict(
        revision=idx.revision,
        config=idx.config,
        chunks=idx.chunks,
        sources=[d.name for d in idx.docs],
        dimensions=idx.matrix.shape[1],
        xy=idx.xy.tolist() if idx.chunks else [],
        elapsed=idx.elapsed,
        golden=GOLD,
        groq=model() if os.getenv("GROQ_API_KEY") else None,
    )


@app.get("/api/index")
def state():
    return describe(app.state.index)


@app.put("/api/index")
def configure(config: Config, revision: str):
    with mutation:
        idx = current(revision)
        app.state.index = build(idx.docs, config)
        return state()


@app.post("/api/sample")
def restore(revision: str):
    with mutation:
        idx = current(revision)
        app.state.index = build(sample(), idx.config)
        return state()


@app.post("/api/documents")
def upload(files: list[UploadFile], revision: str, replace: bool = False):
    with mutation:
        idx = current(revision)
        docs = [] if replace else list(idx.docs)
        if len(docs) + len(files) > 40:
            raise ValueError("Limit the collection to 40 files.")
        for position, file in enumerate(files, 1):
            data = file.file.read(MAX_BYTES + 1)
            try:
                doc = read_document(file.filename or "", data)
                if any(d.name == doc.name for d in docs):
                    raise ValueError(
                        f"{doc.name} already exists. Rename it or remove the original."
                    )
            except ValueError as exc:
                # Never log the name, file contents or arbitrary parser messages.
                reason = (
                    str(exc.__cause__)
                    if isinstance(exc.__cause__, PDFError)
                    else "Check file format, size, readable text and duplicate names."
                )
                logger.warning(
                    "Import rejected during parsing (file %d of %d, %d bytes). %s",
                    position,
                    len(files),
                    len(data),
                    reason,
                )
                raise
            docs.append(doc)
        try:
            app.state.index = build(docs, idx.config)
        except ValueError as exc:
            logger.warning("Import rejected during indexing. %s", exc)
            raise
        logger.info(
            "Imported %d files, index now contains %d chunks",
            len(files),
            len(app.state.index.chunks),
        )
        return state()


@app.delete("/api/documents")
def remove(name: str, revision: str):
    with mutation:
        idx = current(revision)
        app.state.index = build([d for d in idx.docs if d.name != name], idx.config)
        return state()


@app.get("/api/vector/{chunk_id}")
def vector(chunk_id: int, revision: str):
    idx = current(revision)
    if not 0 <= chunk_id < len(idx.chunks):
        raise HTTPException(404, "Unknown chunk.")
    return idx.matrix[chunk_id].tolist()


class Query(Search):
    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)
    ]
    groq: bool = False


@app.post("/api/query")
def query(request: Query, revision: str):
    idx = current(revision)
    start = time.perf_counter()
    result = idx.rank(request.question, request)
    middle = time.perf_counter()
    passages = [idx.chunks[i].text for i in result["hits"]]
    answer, payload = generate(request.question, passages, request.groq)
    return dict(
        **result,
        request=request,
        answer=answer,
        prompt=payload,
        system=SYSTEM if request.groq else None,
        retrieval_ms=round((middle - start) * 1000, 2),
        generation_ms=round((time.perf_counter() - middle) * 1000, 2),
    )


@app.post("/api/evaluate")
def benchmark(request: Evaluation, revision: str):
    return evaluate(current(revision), request)


if Path("dist").is_dir():
    app.mount("/", StaticFiles(directory="dist", html=True), name="ui")
