"""PDF bytes -> lines of text, with where each line sits on the page.

Some counties only publish the details of an inspection as a PDF report. This gives an
adapter the lines, and the adapter knows what they mean. A scan or a print-out saved as a
picture has no text in it, so `lines` comes back empty and `ocr` can read the picture. OCR
gets some characters wrong, so an adapter has to check what it says.
"""

from __future__ import annotations

import csv
import io
import os
import subprocess
from bisect import bisect_left
from dataclasses import dataclass, field

import pdfplumber
import pypdfium2
from pdfminer.pdfexceptions import PDFException
from pdfplumber.utils.exceptions import PdfminerException

MAX_BYTES = 10_000_000
MAX_PAGES = 40
OCR_PAGES = 10  # a few seconds each
OCR_SIDE = 1600  # points, about twice a letter page
DPI = 300


class Unreadable(ValueError):
    """Not a PDF we can or want to open."""


@dataclass(frozen=True)
class Line:
    page: int  # from 1
    x0: float
    x1: float
    top: float
    bold: bool | None  # most of the line is. None when it was read from a picture
    text: str
    starts: tuple[float, ...] = field(default=(), repr=False, compare=False)  # x of each letter

    def cut(self, x: float) -> tuple[str, str]:
        """The text left and right of a column that starts at x. For a table with no lines
        around its cells, where nothing in the text says where one ends."""
        left = bisect_left(self.starts, x)  # letters only, since a PDF doesn't draw its spaces
        for i, c in enumerate(self.text):
            if not c.isspace():
                if not left:
                    return self.text[:i].rstrip(), self.text[i:]
                left -= 1
        return self.text, ""


def lines(data: bytes, pages: int = MAX_PAGES) -> list[Line]:
    """Every line of text, in reading order. The files come from outside, so a huge or broken
    one is refused instead of tying up the pull. `pages` is the most it may have."""
    if not data.startswith(b"%PDF"):
        raise Unreadable("not a PDF")
    if len(data) > MAX_BYTES:
        raise Unreadable("too big")
    return _pages(data, pages, _text)


def tables(data: bytes, page: int) -> list[list[list[str]]]:
    """The tables on one page, as rows of cells. For forms with a box around each answer,
    where the lines run two columns together."""
    try:
        with pdfplumber.open(io.BytesIO(data)) as doc:
            found = doc.pages[page - 1].extract_tables() if page <= len(doc.pages) else []
    except (PDFException, PdfminerException, pypdfium2.PdfiumError) as e:
        raise Unreadable("broken PDF") from e
    return [[[c or "" for c in row] for row in t] for t in found]


def ocr(data: bytes) -> list[Line]:
    """The same lines, read off a picture of each page. Needs the tesseract program."""
    return _pages(data, OCR_PAGES, _picture)


def _pages(data: bytes, most: int, read) -> list[Line]:
    out = []
    try:
        with pdfplumber.open(io.BytesIO(data)) as doc:
            if len(doc.pages) > most:
                raise Unreadable("too many pages")
            for n, page in enumerate(doc.pages, 1):
                out += read(n, page)
                page.close()  # frees what the page loaded
    except (PDFException, PdfminerException, pypdfium2.PdfiumError) as e:
        raise Unreadable("broken PDF") from e
    return out


def _text(n: int, page) -> list[Line]:
    return [_line(n, row) for row in page.extract_text_lines(return_chars=True)]


def _picture(n: int, page) -> list[Line]:
    if max(page.width, page.height) > OCR_SIDE:
        raise Unreadable("too big")
    png = io.BytesIO()
    page.to_image(resolution=DPI).original.convert("L").save(png, "PNG")
    # 11 is "sparse text". The modes that look for a layout skip the column of numbers.
    command = ["tesseract", "stdin", "stdout", "--psm", "11", "--dpi", str(DPI), "tsv"]
    try:
        done = subprocess.run(
            command,
            input=png.getvalue(),
            capture_output=True,
            timeout=120,
            check=True,
            env={**os.environ, "OMP_THREAD_LIMIT": "1"},  # more threads are no faster
        )
    except FileNotFoundError as e:
        raise Unreadable("tesseract isn't installed") from e
    except subprocess.SubprocessError as e:
        raise Unreadable("tesseract failed") from e
    return words_to_lines(n, done.stdout.decode("utf-8", "replace"))


def words_to_lines(page: int, tsv: str) -> list[Line]:
    """Sparse text comes as loose words, so put the ones at the same height on one line."""
    words = []
    for w in csv.DictReader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE):
        if any(c.isalnum() for c in w["text"] or ""):  # the rest is table borders and dirt
            left, top, width, height = (
                int(w[k]) * 72 / DPI for k in ("left", "top", "width", "height")
            )
            words.append((top + height / 2, left, left + width, top, height, w["text"].strip()))
    rows: list[list[tuple]] = []
    for w in sorted(words):
        if rows and w[0] - rows[-1][0][0] < rows[-1][0][4] / 2:
            rows[-1].append(w)
        else:
            rows.append([w])
    return [
        Line(
            page=page,
            x0=round(min(w[1] for w in row), 1),
            x1=round(max(w[2] for w in row), 1),
            top=round(min(w[3] for w in row), 1),
            bold=None,
            text=" ".join(w[5] for w in sorted(row, key=lambda w: w[1])),
        )
        for row in rows
    ]


def _line(page: int, row: dict) -> Line:
    fonts = ["Bold" in c["fontname"] for c in row["chars"] if c["text"].strip()]
    return Line(
        page=page,
        x0=round(row["x0"], 1),
        x1=round(row["x1"], 1),
        top=round(row["top"], 1),
        bold=sum(fonts) * 2 > len(fonts),
        text=row["text"].strip(),
        starts=tuple(c["x0"] for c in row["chars"] if c["text"].strip()),
    )
