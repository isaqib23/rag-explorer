import io
import time

import pytest
from fastapi import HTTPException

from backend.index import Config
from backend.ingest import read_document
from backend.jobs import Jobs
from backend.main import build
from backend.storage import Storage
from backend.webpages import fetch, validate


def test_reload_and_isolation():
    store = Storage()
    owner, _, token = store.identify(None)
    other, _, _ = store.identify(None)
    token = store.account(owner, token, "register", "testuser", "passphrase-abc")
    doc = read_document("source.txt", b"Travel and light")
    index = build([doc], Config(model="local-tfidf"))
    store.save("home", owner, "My data", index)
    store.db.close()
    store = Storage()
    try:
        assert store.identify(token)[:2] == (owner, "testuser")
        assert not store.spaces(other)
        with pytest.raises(HTTPException):
            store.load("home", other)
        old = store.load("home", owner)
        assert old.revision == index.revision
        assert (old.matrix == index.matrix).all()
        with pytest.raises(HTTPException):
            store.save("home", owner, None, index, "stale")
        logged_in = store.account(other, None, "login", "testuser", "passphrase-abc")
        assert store.identify(logged_in)[0] == owner
    finally:
        store.db.close()


def test_job_ownership():
    jobs = Jobs()
    try:
        job = jobs.submit("a", lambda progress: 42)["job"]
        with pytest.raises(HTTPException):
            jobs.status(job, "b")
        for _ in range(50):
            if jobs.status(job, "a")["state"] == "done":
                break
            time.sleep(0.01)
        assert jobs.status(job, "a")["result"] == 42
    finally:
        jobs.pool.shutdown()


def test_office_formats():
    import docx
    import openpyxl
    import pptx

    word = docx.Document()
    word.add_paragraph("Seashells")
    workbook = openpyxl.Workbook()
    workbook.active.append(["Seashells", 123])
    deck = pptx.Presentation()
    deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text = "Seashells"
    for ext, obj in [("docx", word), ("xlsx", workbook), ("pptx", deck)]:
        buf = io.BytesIO()
        obj.save(buf)
        assert (
            "Seashells" in read_document(f"beach.{ext}", buf.getvalue()).sections[0][1]
        )


def test_crawl_only_public_https():
    with pytest.raises(ValueError):
        validate("file:///etc/passwd")
    with pytest.raises(ValueError):
        fetch("https://127.0.0.1/", "127.0.0.1")


def test_archived_chat_is_scoped_and_deleted(monkeypatch, tmp_path):
    import pytest
    from fastapi import HTTPException

    from backend.index import Config
    from backend.main import build, sample
    from backend.storage import Storage

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("RAG_DB", str(tmp_path / "chats.sqlite"))
    store = Storage()
    owner, _, _ = store.identify(None)
    idx = build(sample(), Config(model="local-tfidf"))
    store.save("abc", owner, "Sample", idx)
    turn = {"request": {"question": "Test", "source": ""}}
    thread = store.append_turn("abc", idx.revision, "", turn)
    store.append_turn("abc", idx.revision, thread, turn)
    store.db.close()
    store = Storage()
    assert len(store.turns("abc", thread)) == 2
    assert store.chats("other") == []
    with pytest.raises(HTTPException):
        store.turns("other", thread)
    with pytest.raises(HTTPException):
        store.append_turn("abc", "stale", thread, turn)
    store.forget_chat("abc", thread)
    assert store.chats("abc") == []
    assert not store.sql("SELECT * FROM turns").fetchall()
    store.db.close()
