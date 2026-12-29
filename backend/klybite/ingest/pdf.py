"""PDF bytes -> lines of text, with where each line sits on the page.

Some counties only publish the details of an inspection as a PDF report. This gives an
adapter the lines, and the adapter knows what they mean. A scan or a print-out saved as a
picture has no text in it, so it comes back with no lines.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

import pdfplumber
from pdfminer.pdfexceptions import PDFException
from pdfplumber.utils.exceptions import PdfminerException

MAX_BYTES = 10_000_000
MAX_PAGES = 40


class Unreadable(ValueError):
    """Not a PDF we can or want to open."""


@dataclass(frozen=True)
class Line:
    page: int  # from 1
    x0: float
    x1: float
    top: float
    bold: bool  # most of the line is
    text: str


def lines(data: bytes) -> list[Line]:
    """Every line of text, in reading order. The files come from outside, so a huge or broken
    one is refused instead of tying up the pull."""
    if not data.startswith(b"%PDF"):
        raise Unreadable("not a PDF")
    if len(data) > MAX_BYTES:
        raise Unreadable("too big")
    out = []
    try:
        with pdfplumber.open(io.BytesIO(data)) as doc:
            if len(doc.pages) > MAX_PAGES:
                raise Unreadable("too many pages")
            for n, page in enumerate(doc.pages, 1):
                for row in page.extract_text_lines(return_chars=True):
                    out.append(_line(n, row))
                page.close()  # frees what the page loaded
    except (PDFException, PdfminerException) as e:
        raise Unreadable("broken PDF") from e
    return out


def _line(page: int, row: dict) -> Line:
    fonts = ["Bold" in c["fontname"] for c in row["chars"] if c["text"].strip()]
    return Line(
        page=page,
        x0=round(row["x0"], 1),
        x1=round(row["x1"], 1),
        top=round(row["top"], 1),
        bold=sum(fonts) * 2 > len(fonts),
        text=row["text"].strip(),
    )
