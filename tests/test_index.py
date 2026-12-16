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


def test_comparison_matches_individual_runs():
    idx = Index(
        [read_document("f.txt", b"spring bloom\n\nbloom\n\nspring buds")],
        Config(model="local-tfidf"),
    )
    result = idx.rank("spring bloom", Search())
    for method, ids in result["rankings"].items():
        assert ids == idx.rank("spring bloom", Search(method=method))["hits"]
    assert result["hybrid"][0] == pytest.approx(2 / 61)


def test_window_across_paragraphs():
    doc = read_document("a.txt", b"one two\n\nthree four five")
    chunks = split([doc], 3, 1, "window")
    assert [c.text for c in chunks] == ["one two three", "three four five"]


def test_pdf_with_text():
    import io

    from PyPDF2 import PdfWriter
    from PyPDF2.generic import DecodedStreamObject, DictionaryObject, NameObject

    pdf = PdfWriter()
    pdf.add_blank_page(width=200, height=200)
    font = DictionaryObject(
        {
            NameObject(k): NameObject(v)
            for k, v in {
                "/Type": "/Font",
                "/Subtype": "/Type1",
                "/BaseFont": "/Helvetica",
                "/Encoding": "/WinAnsiEncoding",
            }.items()
        }
    )
    pdf.pages[0][NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
    )
    content = DecodedStreamObject()
    content.set_data(b"BT /F1 12 Tf 10 100 Td (A sample passage) Tj ET")
    pdf.pages[0][NameObject("/Contents")] = pdf._add_object(content)
    output = io.BytesIO()
    pdf.write(output)
    assert read_document("a.pdf", output.getvalue()).sections == [
        ("Page 1", "A sample passage")
    ]


def test_context_retry_keeps_order_and_both_halves(monkeypatch):
    import httpx

    from backend.index import embed

    def post(self, url, *, json):
        assert json["truncate"] is False
        request = httpx.Request("POST", "http://localhost/api/embed")
        batch = json["input"]
        if any(len(t) > 4 for t in batch):
            return httpx.Response(
                400,
                request=request,
                json={"error": "the input length exceeds the context length"},
            )
        rows = [[t.count("a"), t.count("b")] for t in batch]
        return httpx.Response(200, request=request, json={"embeddings": rows})

    monkeypatch.setattr(httpx.Client, "post", post)
    result = embed(["a", "aaaa bbbb", "aaaabbbb", "b"], "all-minilm")
    np.testing.assert_allclose(result, [[1, 0], [2, 2], [2, 2], [0, 1]])


def test_unrelated_ollama_errors_are_not_retried(monkeypatch):
    import httpx

    from backend.index import embed

    calls = []

    def reject(self, url, *, json):
        calls.append(url)
        return httpx.Response(
            400,
            request=httpx.Request("POST", "http://localhost/api/embed"),
            json={"error": "unsupported model"},
        )

    monkeypatch.setattr(httpx.Client, "post", reject)
    with pytest.raises(ValueError, match="HTTP 400"):
        embed(["a", "b"], "all-minilm")
    assert calls == ["/api/embed"]


def test_only_image_pages_use_ocr(monkeypatch):
    from types import SimpleNamespace

    from backend import pdf

    class Page(dict):
        def extract_text(self):
            return self["text"]

    pages = [
        Page(text="selectable"),
        Page({"/Contents": True}, text=" "),
        Page(text=""),
    ]
    monkeypatch.setattr(
        pdf, "PdfReader", lambda _: SimpleNamespace(pages=pages, is_encrypted=False)
    )
    calls = []

    def read_page(data, n):
        calls.append(n)
        return "recognized"

    monkeypatch.setattr(pdf, "ocr_page", read_page)
    doc = read_document("mixed.pdf", b"%PDF-1.6")
    assert calls == [2]
    assert doc.sections == [("Page 1", "selectable"), ("Page 2 · OCR", "recognized")]


def test_cross_encoder_reranks_only_the_filtered_shortlist(monkeypatch):
    docs = [
        read_document("other.txt", b"orchid orchid orchid"),
        read_document(
            "plants.txt",
            b"\n\n".join(f"orchid variety {i}".encode() for i in range(25)),
        ),
    ]
    idx = Index(docs, Config(model="local-tfidf"))
    opts = Search(method="bm25", source="plants.txt", k=3, rerank="cross")
    seen = []

    def score(question, passages):
        assert question == "orchid"
        seen.extend(passages)
        return np.arange(1, len(passages) + 1) / 100

    monkeypatch.setattr("backend.retrieval.pair_scores", score)
    result = idx.rank("orchid", opts)
    assert seen == [c.text for c in idx.chunks[1:21]]
    assert result["hits"] == [20, 19, 18]
    assert result["rankings"]["bm25"] == [1, 2, 3]
    assert result["reranking"]["candidates"] == list(range(1, 21))
    assert result["timings"]["Rerank"] >= 0
    assert result["scores"][0] == result["scores"][21] == 0
    assert not idx.rank("unrelated", opts)["hits"]
    assert len(seen) == 20


def test_local_cross_encoder_pairs():
    from backend.cross_encoder import DIRECTORY, pair_scores

    if not (DIRECTORY / "model.onnx").exists():
        pytest.skip("Run python -m backend.cross_encoder to install the model")
    scores = pair_scores(
        "Where is Paris?", ["Paris is in France.", "lunar orbit " * 800] * 3
    )
    assert len(scores) == 6
    assert min(scores[::2]) > max(scores[1::2])
