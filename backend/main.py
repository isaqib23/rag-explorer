import json
import logging
import os
import time
from collections import OrderedDict, defaultdict, deque
from contextlib import asynccontextmanager
from dataclasses import replace as update
from pathlib import Path
from threading import RLock
from typing import Annotated, Literal
from uuid import uuid4

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from starlette.concurrency import run_in_threadpool

from .agent import Comparison, Run
from .assistant import Message, answer
from .decomposition import Assessment, assess
from .evaluation import GOLD, Evaluation, evaluate
from .generation import (
    INSTRUCTION,
    PERSONAL,
    SYSTEM,
    audit,
    billing,
    chat_models,
    generate,
    model,
    verify,
)
from .index import Config, Index, Search
from .ingest import MAX_BYTES, read_document
from .jobs import Jobs
from .knowledge import graph_data
from .lab import Experiment, draft, experiment, signature
from .pdf import PDFError, preview
from .retrieval import passages
from .storage import SESSION_SECONDS, Storage
from .webpages import crawl

load_dotenv()
mutation = RLock()
logger = logging.getLogger("uvicorn.error")
COOKIE = "rag_session"


def sample():
    folder = Path(__file__).with_name("sample")
    return [
        read_document(p.name, p.read_bytes())
        for p in sorted(
            folder.glob("*.md"), key=lambda p: (not p.name.startswith("RAG"), p.name)
        )
    ]


def build(docs, config, previous=None, progress=None):
    start = time.perf_counter()
    idx = Index(docs, config, previous=previous, progress=progress)
    idx.revision = uuid4().hex
    idx.elapsed = round((time.perf_counter() - start) * 1000, 1)
    return idx


@asynccontextmanager
async def lifespan(app):
    app.state.store = Storage()
    app.state.cache = OrderedDict()
    app.state.jobs = Jobs()
    app.state.limits = defaultdict(deque)
    app.state.counts = defaultdict(int)
    try:
        yield
    finally:
        app.state.jobs.pool.shutdown()
        app.state.store.db.close()


app = FastAPI(title="RAG Explorer", lifespan=lifespan)


@app.get("/health")
def health():
    with app.state.store.transaction():
        app.state.store.sql("SELECT 1")
    return {"ok": True}


def set_session(response, token):
    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_SECONDS,
        httponly=True,
        samesite="strict",
        secure=os.getenv("SECURE_COOKIE") == "1",
    )


@app.middleware("http")
async def access(request: Request, call_next):
    path = request.url.path
    if not path.startswith("/api/"):
        return await call_next(request)
    if request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Use the app directly."}, 403)
    now = time.monotonic()
    ip = request.client.host if request.client else "local"
    auth = path == "/api/account"
    bucket = app.state.limits[ip, auth]
    while bucket and now - bucket[0] > 60:
        bucket.popleft()
    if len(bucket) >= (12 if auth else 600):
        return JSONResponse({"detail": "Rate limit reached. Retry in a minute."}, 429)
    bucket.append(now)
    try:
        owner, user, token = await run_in_threadpool(
            app.state.store.identify, request.cookies.get(COOKIE)
        )
    except psycopg.OperationalError:
        logger.warning("Database unavailable during session lookup")
        return JSONResponse(
            {"detail": "Database unavailable. Retry in a few seconds."}, 503
        )
    request.state.owner = owner
    request.state.user = user
    request.state.token = token or request.cookies.get(COOKIE)
    response = await call_next(request)
    if token and "set-cookie" not in response.headers:
        set_session(response, token)
    response.headers["Cache-Control"] = "no-store"
    status = response.status_code
    app.state.counts[str(status)] += 1
    logger.info(
        json.dumps(
            dict(
                event="request",
                path=path.split("/")[:3],
                status=status,
                ms=round((time.monotonic() - now) * 1000, 1),
            )
        )
    )
    return response


@app.exception_handler(ValueError)
async def explain(request, exc):
    return JSONResponse({"detail": str(exc)}, 400)


class Account(BaseModel):
    action: Literal["login", "register", "logout"]
    name: str = Field(default="", max_length=48)
    password: str = Field(default="", max_length=256)


@app.post("/api/account")
def account(request: Request, a: Account, response: Response):
    name = a.name.strip().lower()
    if a.action != "logout" and (not name or len(a.password) < 10):
        raise ValueError("Choose a username and a password of at least 10 characters.")
    if request.state.user and a.action != "logout":
        raise ValueError("Sign out before switching accounts.")
    token = app.state.store.account(
        request.state.owner, request.state.token, a.action, name, a.password
    )
    if token:
        set_session(response, token)
    else:
        response.delete_cookie(COOKIE)
    return {"ok": True}


def remember(space, idx):
    app.state.cache[space] = idx
    app.state.cache.move_to_end(space)
    if len(app.state.cache) > 8:
        app.state.cache.popitem(last=False)


def resolve(request, revision=None):
    owner = request.state.owner
    store = app.state.store
    with mutation:
        spaces = store.spaces(owner)
        wanted = request.headers.get("x-workspace")
        if not spaces and not wanted:
            space = uuid4().hex
            try:
                idx = build(
                    sample(), Config(model=os.getenv("EMBED_MODEL", "all-minilm"))
                )
            except ValueError:
                idx = build(sample(), Config(model="local-tfidf"))
            store.save(space, owner, "Getting started", idx)
            remember(space, idx)
        else:
            space = wanted or spaces[0]["id"]
            if not any(s["id"] == space for s in spaces):
                raise HTTPException(404, "Workspace not found.")
            idx = app.state.cache.get(space)
            if idx is None:
                idx = store.load(space, owner)
                remember(space, idx)
        if revision is not None and idx.revision != revision:
            raise HTTPException(
                409, "This workspace changed. Reload to see the latest collection."
            )
        return space, idx


def describe(request, space, idx):
    store = app.state.store
    return dict(
        revision=idx.revision,
        config=idx.config,
        chunks=idx.chunks,
        sources=[d.name for d in idx.docs],
        metadata=[
            dict(name=d.name, tag=d.tag, added=d.added, pdf=d.pdf is not None)
            for d in idx.docs
        ],
        dimensions=idx.matrix.shape[1],
        xy=idx.xy.tolist() if idx.chunks else [],
        elapsed=idx.elapsed,
        reused=idx.reused,
        golden=GOLD,
        groq=model() if os.getenv("GROQ_API_KEY") else None,
        chat=chat_models()[0],
        models=chat_models(),
        signature=signature(idx),
        workspace=space,
        spaces=store.spaces(request.state.owner),
        user=request.state.user,
        storage="PostgreSQL + pgvector" if store.pg else "SQLite",
    )


@app.get("/api/index")
def state(request: Request):
    return describe(request, *resolve(request))


class Space(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=48)
    ]
    starter: bool = False


@app.post("/api/workspaces")
def create(request: Request, body: Space):
    _, current = resolve(request)
    space = uuid4().hex
    idx = build(sample() if body.starter else [], current.config, current)
    with mutation:
        app.state.store.save(space, request.state.owner, body.name, idx)
        remember(space, idx)
    return describe(request, space, idx)


@app.delete("/api/workspaces")
def delete(request: Request, revision: str):
    with mutation:
        space, _ = resolve(request, revision)
        app.state.store.drop(space, request.state.owner)
        app.state.cache.pop(space, None)
    return {"ok": True}


@app.get("/api/status")
def status(request: Request):
    _, idx = resolve(request)
    return dict(
        counts=app.state.counts,
        bytes=idx.matrix.nbytes,
        documents=len(idx.docs),
        chunks=len(idx.chunks),
    )


@app.get("/api/jobs/{key}")
def poll(request: Request, key: str):
    space, _ = resolve(request)
    return app.state.jobs.status(key, space)


def change(request, revision, produce, config=None):
    space, old = resolve(request, revision)
    owner = request.state.owner

    def work(progress):
        docs = produce(old, progress)
        if len(docs) > 40:
            raise ValueError("Limit the collection to 40 files.")
        checksums = set()
        names = set()
        for doc in docs:
            if doc.name in names:
                raise ValueError(f"{doc.name} already exists. Remove it first.")
            if doc.checksum and doc.checksum in checksums:
                raise ValueError(f"{doc.name} duplicates another document's contents.")
            names.add(doc.name)
            checksums.add(doc.checksum)
        progress(29, "Splitting into passages")
        idx = build(docs, config or old.config, old, progress)
        progress(95, "Saving changes")
        with mutation:
            app.state.store.save(space, owner, None, idx, revision)
            remember(space, idx)
        return {"revision": idx.revision}

    if request.headers.get("prefer") == "respond-async":
        return app.state.jobs.submit(space, work)
    work(lambda *_: None)
    return state(request)


@app.put("/api/index")
def configure(request: Request, config: Config, revision: str):
    return change(request, revision, lambda old, _: old.docs, config)


@app.post("/api/refresh-tables")
def refresh_tables(request: Request, revision: str):
    def refresh(old, progress):
        docs = list(old.docs)
        for i, d in enumerate(docs):
            if d.pdf:
                progress(
                    5 + int(i * 22 / len(docs)),
                    f"Reading PDF tables · {i + 1}/{len(docs)}",
                )
                docs[i] = update(read_document(d.name, d.pdf), tag=d.tag, added=d.added)
        return docs

    return change(request, revision, refresh)


@app.post("/api/sample")
def restore(request: Request, revision: str):
    return change(request, revision, lambda *_: sample())


@app.post("/api/documents")
def upload(
    request: Request,
    files: list[UploadFile],
    revision: str,
    replace: bool = False,
    tag: str = "",
):
    if len(files) > 40 or len(tag) > 60:
        raise ValueError("Use up to 40 files and a tag of up to 60 characters.")
    items = []
    for file in files:
        data = file.file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("Each file must be 10 MiB or smaller.")
        items.append((file.filename or "", data))

    def parse(old, progress):
        docs = [] if replace else list(old.docs)
        for i, (name, data) in enumerate(items):
            progress(
                4 + int(22 * i / len(items)), f"Reading file {i + 1} of {len(items)}"
            )
            try:
                docs.append(update(read_document(name, data), tag=tag.strip()))
            except ValueError as exc:
                reason = (
                    str(exc.__cause__)
                    if isinstance(exc.__cause__, PDFError)
                    else "File parsing failed"
                )
                logger.warning(
                    "Rejected file %d (%d bytes). %s", i + 1, len(data), reason
                )
                raise
        return docs

    return change(request, revision, parse)


class Website(BaseModel):
    url: str = Field(max_length=2048)
    pages: int = Field(default=1, ge=1, le=5)
    tag: str = Field(default="", max_length=60)


@app.post("/api/web")
def website(request: Request, revision: str, body: Website):
    def parse(old, progress):
        return old.docs + [
            update(doc, tag=body.tag) for doc in crawl(body.url, body.pages, progress)
        ]

    return change(request, revision, parse)


@app.delete("/api/documents")
def remove(request: Request, name: str, revision: str):
    return change(
        request, revision, lambda old, _: [d for d in old.docs if d.name != name]
    )


@app.get("/api/vector/{chunk_id}")
def vector(request: Request, chunk_id: int, revision: str):
    _, idx = resolve(request, revision)
    if not 0 <= chunk_id < len(idx.chunks):
        raise HTTPException(404, "Unknown chunk.")
    return idx.matrix[chunk_id].tolist()


@app.post("/api/ask")
def ask_documents(request: Request, body: Message, revision: str):
    space, idx = resolve(request, revision)
    reply = answer(idx, body)
    if body.save:
        reply["thread"] = app.state.store.append_turn(
            space, revision, body.thread, reply
        )
    return reply


@app.get("/api/chats")
def chats(request: Request):
    return app.state.store.chats(resolve(request)[0])


@app.get("/api/chats/{thread}")
def turns(request: Request, thread: str):
    return app.state.store.turns(resolve(request)[0], thread)


@app.delete("/api/chats/{thread}")
def forget_chat(request: Request, thread: str):
    app.state.store.forget_chat(resolve(request)[0], thread)
    return {"ok": True}


@app.get("/api/reader/{position}")
def read_page(request: Request, position: int, revision: str, number: int = 1):
    import io

    from PyPDF2 import PdfReader

    _, idx = resolve(request, revision)
    if not 0 <= position < len(idx.docs) or not idx.docs[position].pdf:
        raise ValueError("Choose a PDF.")
    data = idx.docs[position].pdf
    count = len(PdfReader(io.BytesIO(data)).pages)
    if not 1 <= number <= count:
        raise ValueError("Choose an existing page.")
    image, _ = preview(data, number, "", False, 0)
    return Response(
        image, media_type="image/jpeg", headers={"X-Page-Count": str(count)}
    )


class Query(Search):
    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)
    ]
    groq: bool = False


@app.post("/api/compare/assess")
def assess_comparison(request: Request, body: Assessment, revision: str):
    _, idx = resolve(request, revision)
    return assess(idx, body)


@app.post("/api/compare")
async def compare(request: Request, body: Comparison, revision: str):
    _, idx = await run_in_threadpool(resolve, request, revision)
    run = Run(idx, body)

    async def events():
        stream = run.stream()
        while not await request.is_disconnected():
            line = await run_in_threadpool(next, stream, None)
            if line is None:
                break
            yield line

    return StreamingResponse(
        events(), media_type="application/x-ndjson", headers={"X-Accel-Buffering": "no"}
    )


@app.post("/api/query")
def query(req: Request, request: Query, revision: str):
    _, idx = resolve(req, revision)
    start = time.perf_counter()
    result = idx.rank(request.question, request)
    middle = time.perf_counter()
    context = passages(idx, result["hits"], request.parent)
    usage = {"input": 0, "output": 0, "estimated": False}
    answer, payload = generate(
        request.question, context, request.groq, request.local, request.mask, usage
    )
    generated = bool(context) and (request.groq or request.local)
    checks = verify(answer, list(payload["passages"].values())) if generated else []
    notes = []
    combined = " ".join([request.question, *context])
    if PERSONAL.search(combined):
        notes.append(
            "Possible email or phone number detected. "
            + ("Masked for generation." if request.mask else "Masking is off.")
        )
    if INSTRUCTION.search(combined):
        notes.append("Possible embedded instruction removed before answering.")
    if not context:
        notes.append(
            "No evidence reached the answer stage. Try a lower minimum or remove filters."
        )
    elif not any(result["bm25"][i] > 0 for i in result["hits"]):
        notes.append("No keyword overlap. Check the meaning of the closest matches.")
    if any(c["status"] != "Text match" for c in checks):
        notes.append("Check citations before relying on this answer.")
    if not generated and context:
        notes.append("The answer quotes the highest-ranked context.")
    if not notes:
        notes.append("Citations have overlapping words. Check the source for meaning.")
    return dict(
        **result,
        request=request,
        answer=answer,
        prompt=payload,
        system=SYSTEM if generated else None,
        checks=checks,
        notes=notes,
        usage=usage,
        cost=billing(usage, request.groq),
        generator=model()
        if request.groq
        else os.getenv("CHAT_MODEL", "qwen2.5:1.5b")
        if request.local
        else "Extractive",
        retrieval_ms=round((middle - start) * 1000, 2),
        generation_ms=round((time.perf_counter() - middle) * 1000, 2),
    )


class CheckAnswer(BaseModel):
    answer: str = Field(max_length=12000)
    hits: list[int] = Field(max_length=20)
    parent: bool = False
    mask: bool = True


@app.post("/api/audit")
def review_answer(request: Request, revision: str, body: CheckAnswer):
    from .generation import protect

    _, idx = resolve(request, revision)
    if any(i < 0 or i >= len(idx.chunks) for i in body.hits):
        raise ValueError("This answer belongs to a different index.")
    evidence = [protect(p, body.mask) for p in passages(idx, body.hits, body.parent)]
    return audit(body.answer, evidence)


@app.post("/api/evaluate")
def benchmark(req: Request, request: Evaluation, revision: str):
    return evaluate(resolve(req, revision)[1], request)


@app.post("/api/similarity")
def similarity(request: Request, revision: str, ids: list[int]):
    _, idx = resolve(request, revision)
    if len(ids) > 20 or any(i < 0 or i >= len(idx.chunks) for i in ids):
        raise ValueError("Choose up to 20 valid passages.")
    rows = idx.matrix[ids]
    return (rows @ rows.T).clip(-1, 1).tolist()


@app.get("/api/page/{chunk_id}")
def page(request: Request, chunk_id: int, revision: str):
    _, idx = resolve(request, revision)
    if not 0 <= chunk_id < len(idx.chunks):
        raise HTTPException(404, "Unknown passage.")
    c = idx.chunks[chunk_id]
    doc = next(d for d in idx.docs if d.name == c.source)
    if not doc.pdf or not c.location.startswith("Page "):
        raise ValueError("Use a PDF with page-aware chunking to see the original.")
    image, count = preview(
        doc.pdf,
        int(c.location.split()[1]),
        c.text,
        "OCR" in c.location,
        c.start,
        table=" · Table " in c.location,
    )
    return Response(
        image, media_type="image/jpeg", headers={"X-Matched-Words": str(count)}
    )


@app.post("/api/graph")
def graph(request: Request, revision: str, body: Search):
    return graph_data(resolve(request, revision)[1], body.source)


@app.post("/api/drafts")
def drafts(request: Request, revision: str):
    return draft(resolve(request, revision)[1])


@app.get("/api/experiments")
def experiments(request: Request):
    space, _ = resolve(request)
    return app.state.store.experiments(space)


@app.post("/api/experiments")
def run_experiment(request: Request, revision: str, body: Experiment):
    space, idx = resolve(request, revision)

    def work(progress):
        record = experiment(idx, body, progress)
        latest = app.state.store.experiments(space, record)[0]
        return {"experiment": latest["id"]}

    return app.state.jobs.submit(space, work)


if Path("dist").is_dir():
    app.mount("/", StaticFiles(directory="dist", html=True), name="ui")
