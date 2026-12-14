import sqlite3

import numpy as np
import pytest

from backend.index import Config, Index, Search
from backend.ingest import read_document, split


def test_overlap_and_section_boundaries():
    doc = read_document("a.md", b"one two three four five six\n\nlast")
    parts = split([doc], 4, 2)
    assert [c.text for c in parts] == [
        "one two three four",
        "three four five six",
        "last",
    ]
    assert [c.start for c in parts] == [0, 2, 0]
    with pytest.raises(ValueError):
        Config(size=10, overlap=10)


def test_sqlite():
    db = sqlite3.connect(":memory:")
    db.execute('create table "a b"(title, thumbnail)')
    db.execute("insert into [a b] values (?, ?)", ("Travel", b"skip"))
    doc = read_document("travel.db", db.serialize())
    assert doc.sections == [("a b · row 1", "title: Travel")]
    db.close()


@pytest.mark.parametrize("method", ["cosine", "bm25", "hybrid"])
def test_signals(method):
    doc = read_document("a.csv", b"title,body\na,river bank\nb,plant flower")
    idx = Index([doc], Config(model="local-tfidf"))
    result = idx.rank("river bank", Search(method=method))
    assert result["hits"] == [0]
    np.testing.assert_allclose(np.linalg.norm(idx.matrix, axis=1), 1, atol=1e-6)
    assert not idx.rank("unseen", Search(method=method))["hits"]


def test_exact_cosine(monkeypatch):
    monkeypatch.setattr(
        "backend.index.embed",
        lambda texts, _: (
            np.array([[3, 4], [1, 0]]) if len(texts) == 2 else np.array([[0, 3]])
        ),
    )
    idx = Index([read_document("a.json", b"[1,2]")], Config())
    assert idx.rank("q", Search())["cosine"] == pytest.approx([0.8, 0])
