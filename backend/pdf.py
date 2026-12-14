"""Keep selectable text intact and OCR pages that lack a text layer."""

import io
import os
import subprocess

from PyPDF2 import PdfReader

from .tables import pdf_tables


class PDFError(ValueError):
    """A user-facing diagnosis that does not include document content."""


def ocr_page(data: bytes, page: int) -> str:
    try:
        image = subprocess.run(
            [
                "pdftoppm",
                "-f",
                str(page),
                "-l",
                str(page),
                "-scale-to",
                "2400",
                "-gray",
                "-singlefile",
                "-",
            ],
            input=data,
            capture_output=True,
            timeout=30,
            check=True,
        ).stdout
        result = subprocess.run(
            [
                "tesseract",
                "stdin",
                "stdout",
                "-l",
                os.getenv("OCR_LANG", "eng"),
                "--dpi",
                "220",
            ],
            input=image,
            capture_output=True,
            timeout=60,
            check=True,
        )
    except FileNotFoundError as exc:
        raise PDFError(
            "This PDF needs OCR. Install Poppler and Tesseract or run the Compose build."
        ) from exc
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as exc:
        raise PDFError(
            f"OCR failed on page {page}. Try exporting that page as a searchable PDF."
        ) from exc
    return result.stdout.decode("utf-8").strip()


def pdf_sections(data: bytes):
    if data.startswith(b"bplist00"):
        raise PDFError(
            "This file contains Apple metadata instead of PDF pages. Export or download the original PDF and upload it again."
        )
    if b"%PDF-" not in data[:1024]:
        raise PDFError(
            "Missing PDF header. Download the PDF again or check its file extension."
        )
    pdf = PdfReader(io.BytesIO(data))
    if pdf.is_encrypted and not pdf.decrypt(""):
        raise PDFError("This PDF is password protected. Upload an unlocked copy.")
    tables = pdf_tables(data)
    for n, page in enumerate(pdf.pages, 1):
        if n in tables:
            yield from tables[n]
            continue
        text = page.extract_text() or ""
        if text.strip():
            yield f"Page {n}", text
        else:
            # Leave truly blank pages alone. Poppler renders image-only pages
            # one at a time and pipes the pixels to Tesseract without temp files.
            if page.get("/Contents") is not None:
                yield f"Page {n} · OCR", ocr_page(data, n)


def preview(data: bytes, page: int, text: str, ocr: bool, start: int, table=False):
    """Render just the cited page. Align normalized tokens to page coordinates."""
    import csv
    import re
    from difflib import SequenceMatcher

    from defusedxml import ElementTree
    from PIL import Image, ImageDraw

    try:
        page_args = ["-f", str(page), "-l", str(page)]
        pixels = subprocess.run(
            ["pdftoppm", *page_args, "-scale-to", "2400", "-gray", "-singlefile", "-"],
            input=data,
            capture_output=True,
            timeout=30,
            check=True,
        ).stdout
        image = Image.open(io.BytesIO(pixels)).convert("RGB")
        words = []
        if ocr:
            tsv = subprocess.run(
                [
                    "tesseract",
                    "stdin",
                    "stdout",
                    "-l",
                    os.getenv("OCR_LANG", "eng"),
                    "--dpi",
                    "220",
                    "tsv",
                ],
                input=pixels,
                capture_output=True,
                timeout=60,
                check=True,
            ).stdout.decode()
            for row in csv.DictReader(
                io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE
            ):
                if not row.get("text", "").strip():
                    continue
                x, y, w, h = [int(row[k]) for k in ("left", "top", "width", "height")]
                words.append((row["text"], (x, y, x + w, y + h)))
        else:
            xml = subprocess.run(
                ["pdftotext", *page_args, "-bbox", "-", "-"],
                input=data,
                capture_output=True,
                timeout=30,
                check=True,
            ).stdout
            node = ElementTree.fromstring(xml).find(".//{*}page")
            sx, sy = (
                image.width / float(node.get("width")),
                image.height / float(node.get("height")),
            )
            for word in node.findall(".//{*}word"):
                box = [
                    float(word.attrib[key]) * scale
                    for key, scale in zip(
                        ("xMin", "yMin", "xMax", "yMax"), (sx, sy, sx, sy), strict=True
                    )
                ]
                words.append((word.text or "", box))

        def norm(w):
            return re.sub(r"\W", "", w.casefold())

        # Column headings are repeated in indexed rows but only printed once.
        if table and " | " in text:
            text = " ".join(field.split(": ", 1)[-1] for field in text.split(" | "))
        expected = [norm(w) for w in text.split()]
        actual = [norm(w) for w, _ in words]
        positions = []
        if actual[start : start + len(expected)] == expected:
            positions = list(range(start, start + len(expected)))
        else:
            for block in SequenceMatcher(
                None, expected, actual, autojunk=False
            ).get_matching_blocks():
                if block.size >= min(3, len(expected)):
                    positions.extend(range(block.b, block.b + block.size))
        draw = ImageDraw.Draw(image, "RGBA")
        for i in positions:
            draw.rectangle(words[i][1], fill=(255, 204, 0, 100))
        image.thumbnail((1250, 1600))
        result = io.BytesIO()
        image.save(result, "JPEG", quality=86)
        return result.getvalue(), len(positions)
    except (
        FileNotFoundError,
        subprocess.SubprocessError,
        OSError,
        ValueError,
        AttributeError,
        KeyError,
    ) as exc:
        raise PDFError(
            "Could not render this page. Check Poppler and Tesseract."
        ) from exc
