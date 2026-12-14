"""Read local files into named, independently chunked sections."""

import csv
import hashlib
import io
import json
import re
import sqlite3
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from zipfile import ZipFile

from .pdf import PDFError, pdf_sections
from .retrieval import semantic_boundaries
from .tables import labeled

MAX_BYTES = 10 * 1024**2
MAX_CHARS = 2_000_000
MAX_CHUNKS = 3000


@dataclass(frozen=True)
class Document:
    name: str
    sections: list[tuple[str, str]]
    checksum: str = ""
    added: str = ""
    tag: str = ""
    pdf: bytes | None = None


@dataclass(frozen=True)
class Chunk:
    id: int
    source: str
    location: str
    text: str
    start: int
    end: int


def sqlite_sections(data):
    # A snapshot in RAM, with no filesystem path or user-supplied SQL.
    db = sqlite3.connect(":memory:")
    try:
        db.deserialize(data)
        db.execute("pragma trusted_schema=off")
        db.execute("pragma query_only=on")
        db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_CHARS)
        tables = db.execute("pragma main.table_list").fetchall()
        for _, table, kind, *_ in tables:
            if kind != "table" or table.startswith("sqlite_"):
                continue
            quoted = table.replace('"', '""')
            rows = db.execute(f'select * from "{quoted}"')
            for n, row in enumerate(rows, 1):
                fields = [
                    f"{col[0]}: {v}"
                    for col, v in zip(rows.description, row, strict=True)
                    if v is not None and not isinstance(v, bytes)
                ]
                yield f"{table} · row {n}", " | ".join(fields)
    finally:
        db.close()


def sections(ext, data):
    if ext == ".pdf":
        yield from pdf_sections(data)
    elif ext in {".db", ".sqlite", ".sqlite3"}:
        yield from sqlite_sections(data)
    elif ext in {".docx", ".xlsx", ".pptx"}:
        yield from office_sections(ext, data)
    elif ext in {".txt", ".md", ".csv", ".json", ".jsonl"}:
        text = data.decode("utf-8-sig")
        if ext == ".csv":
            for n, row in enumerate(csv.DictReader(io.StringIO(text)), 1):
                yield f"Row {n}", " | ".join(f"{k}: {v}" for k, v in row.items() if v)
        elif ext in {".json", ".jsonl"}:
            if ext == ".jsonl":
                rows = (json.loads(line) for line in text.splitlines() if line.strip())
            else:
                parsed = json.loads(text)
                rows = parsed if isinstance(parsed, list) else [parsed]
            for n, row in enumerate(rows, 1):
                yield f"Record {n}", json.dumps(row, ensure_ascii=False)
        else:
            for n, part in enumerate(re.split(r"\n\s*\n", text), 1):
                yield f"Section {n}", part
    else:
        raise ValueError(
            "Use PDF, DOCX, XLSX, PPTX, TXT, MD, CSV, JSON, JSONL or SQLite files."
        )


def read_document(name: str, data: bytes) -> Document:
    if len(data) > MAX_BYTES:
        raise ValueError("Each file must be 10 MiB or smaller.")
    name = Path(name.replace("\\", "/")).name
    parts = []
    total = 0
    try:
        for label, text in sections(Path(name).suffix.lower(), data):
            if not text.strip():
                continue
            total += len(text)
            if total > MAX_CHARS or len(parts) >= MAX_CHUNKS:
                raise OverflowError
            parts.append((label, text.strip()))
    except PDFError as exc:
        raise ValueError(f"{name}: {exc}") from exc
    except OverflowError:
        raise ValueError(
            "Reduce the file to 2 million characters and 3,000 sections."
        ) from None
    except Exception as exc:
        raise ValueError(
            f"Cannot parse {name}. Check the format, encoding or encryption."
        ) from exc
    if not parts:
        raise ValueError(
            f"No readable text in {name}. Check for blank pages or try a clearer export."
        )
    return Document(
        name,
        parts,
        hashlib.sha256(data).hexdigest(),
        date.today().isoformat(),
        pdf=data if name.lower().endswith(".pdf") else None,
    )


def split(
    docs: list[Document],
    size: int,
    overlap: int,
    strategy: str = "sections",
    encode=None,
) -> list[Chunk]:
    if not 0 <= overlap < size:
        raise ValueError("Overlap must be smaller than chunk size.")
    chunks = []
    if sum(len(t) for d in docs for _, t in d.sections) > MAX_CHARS:
        raise ValueError("This workspace holds at most 2 million characters.")
    for doc in docs:
        sections = doc.sections
        if strategy == "window" or (
            strategy == "semantic" and doc.name.lower().endswith((".md", ".txt"))
        ):
            sections = [("Document", " ".join(text for _, text in sections))]
        for label, text in sections:
            words = text.split()
            cuts = (
                semantic_boundaries(words, encode, size)
                if strategy == "semantic"
                else {}
            )
            start = 0
            while start < len(words):
                end = min(start + size, len(words))
                if cuts and end < len(words):
                    possible = [
                        i
                        for i in range(start + max(overlap + 1, size // 2), end + 1)
                        if i in cuts
                    ]
                    if possible:
                        end = min(possible, key=cuts.get)
                part = " ".join(words[start:end])
                if len(part) > 8000:
                    raise ValueError(
                        "A chunk exceeds 8,000 characters. Split long fields first."
                    )
                chunks.append(Chunk(len(chunks), doc.name, label, part, start, end))
                if len(chunks) > MAX_CHUNKS:
                    raise ValueError(
                        "Over 3,000 chunks. Increase size or reduce the collection."
                    )
                if end == len(words):
                    break
                start = end - overlap
    return chunks


def office_sections(ext, data):
    with ZipFile(io.BytesIO(data)) as archive:
        if sum(z.file_size for z in archive.infolist()) > MAX_BYTES * 10:
            raise OverflowError
    stream = io.BytesIO(data)
    if ext == ".docx":
        import docx

        document = docx.Document(stream)
        for i, para in enumerate(document.paragraphs, 1):
            yield f"Paragraph {i}", para.text
        for i, table in enumerate(document.tables, 1):
            for j, text in labeled(([c.text for c in row.cells] for row in table.rows)):
                yield f"Table {i} · row {j}", text
    elif ext == ".xlsx":
        import openpyxl

        book = openpyxl.load_workbook(
            stream, read_only=True, data_only=True, keep_links=False
        )
        try:
            for sheet in book:
                for i, text in labeled(sheet.iter_rows(values_only=True)):
                    yield f"{sheet.title} · row {i}", text
        finally:
            book.close()
    else:
        import pptx

        for i, slide in enumerate(pptx.Presentation(stream).slides, 1):
            text = [s.text for s in slide.shapes if s.has_text_frame]
            for t, s in enumerate(slide.shapes, 1):
                if s.has_table:
                    for j, values in labeled(
                        ([c.text for c in row.cells] for row in s.table.rows)
                    ):
                        yield f"Slide {i} · Table {t} · Row {j}", values
            yield f"Slide {i}", " ".join(text)
