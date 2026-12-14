"""Keep selectable text intact and OCR pages that lack a text layer."""

import io
import os
import subprocess

from PyPDF2 import PdfReader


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
    for n, page in enumerate(pdf.pages, 1):
        text = page.extract_text() or ""
        if text.strip():
            yield f"Page {n}", text
        else:
            # Leave truly blank pages alone. Poppler renders image-only pages
            # one at a time and pipes the pixels to Tesseract without temp files.
            if page.get("/Contents") is not None:
                yield f"Page {n} · OCR", ocr_page(data, n)
