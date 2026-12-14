"""Keep source rows and their column labels together during retrieval."""

import io
import logging
import re

import pdfplumber

log = logging.getLogger("uvicorn.error")


def clean(value):
    return " ".join(str(value).split()) if value is not None else ""


def labeled(rows):
    header = None
    for i, row in enumerate(rows, 1):
        values = [clean(c) for c in row]
        if not any(values):
            continue
        if (
            header is None
            and len([v for v in values if v]) >= 2
            and not any(re.fullmatch(r"[\d,%. ]+", v) for v in values)
        ):
            header = values
            yield i, " | ".join(values)
        else:
            yield (
                i,
                " | ".join(
                    f"{header[j]}: {v}"
                    if header and j < len(header) and header[j]
                    else v
                    for j, v in enumerate(values)
                    if v
                ),
            )


def structured_page(page, n):
    tables = page.find_tables()
    # Accept unruled grids only when several rows share a consistent layout.
    aligned = not tables
    if aligned:
        tables = page.find_tables(
            {
                "vertical_strategy": "text",
                "horizontal_strategy": "text",
                "min_words_vertical": 3,
            }
        )
    results = []
    boxes = []
    for table in tables:
        data = [[clean(c) for c in row] for row in table.extract()]
        data = [r for r in data if any(r)]
        if len(data) < 2 or len(data[0]) < 2 or len(data[0]) > 32:
            continue
        if aligned and (
            len(data) < 3
            or not all(data[0])
            or not any(re.search(r"\d", c) for r in data[1:] for c in r)
            or not all(sum(bool(c) for c in r) >= 2 for r in data)
        ):
            continue
        boxes.append(table.bbox)
        for row, text in labeled(data):
            results.append((f"Page {n} · Table {len(boxes)} · Row {row}", text))
    if boxes:

        def outside(obj):
            return not any(
                x <= (obj["x0"] + obj["x1"]) / 2 <= right
                and y <= (obj["top"] + obj["bottom"]) / 2 <= bottom
                for x, y, right, bottom in boxes
            )

        prose = page.filter(outside).extract_text().strip()
        if prose:
            results.insert(0, (f"Page {n}", prose))
    return results


def pdf_tables(data):
    found = {}
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for n, page in enumerate(pdf.pages, 1):
                try:
                    if (
                        page.chars
                        and len(page.chars) < 50000
                        and len(page.edges) < 3000
                    ):
                        rows = structured_page(page, n)
                        if rows:
                            found[n] = rows
                except Exception:
                    log.info("Using original text for page %d", n)
                finally:
                    page.close()
    except Exception:
        log.info("No table layout available, using original PDF extraction")
    return found
