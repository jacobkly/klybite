"""Read the inspections out of a place's history page. Text only, nothing is interpreted here.

Each row is a date, a score, a city and a description. The description starts with the type of
inspection, then has the violations in red (critical) and blue (minor).
"""

from __future__ import annotations

import re
from html.parser import HTMLParser

TABLE_ID = "GridViewAppStatus"
COLUMNS = [
    {"inspection date"},
    {"score"},
    {"city"},
    {"description"},
    {"view report", "report"},  # renamed on Dec 29, 2026
]
NOTHING_YET = "there are no inspection scores available"
TRY_LATER = "We are currently upgrading the system"  # the site's words when a page breaks


class PageChanged(Exception):
    """The page isn't laid out the way we know."""


class Unavailable(Exception):
    """The site says it can't show this page right now."""


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.found = self.inside = self.in_cell = False
        self.color: str | None = None
        self.rows: list[list[list[tuple[str | None, str]]]] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        a = dict(attrs)
        if tag == "table" and a.get("id") == TABLE_ID:
            self.found = self.inside = True
        elif not self.inside:
            return
        elif tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th") and self.rows:
            self.rows[-1].append([])
            self.in_cell = True
        elif tag == "span":
            m = re.search(r"color:\s*(\w+)", a.get("style") or "")
            self.color = m[1].lower() if m else None

    def handle_endtag(self, tag: str) -> None:
        if tag == "table":
            self.inside = False
        elif tag in ("td", "th"):
            self.in_cell, self.color = False, None
        elif tag == "span":
            self.color = None

    def handle_data(self, data: str) -> None:
        if self.inside and self.in_cell:
            self.rows[-1][-1].append((self.color, data))


def _known(header: list[str]) -> bool:
    """The columns we know, in order. Capital letters don't matter."""
    return len(header) == len(COLUMNS) and all(
        h.lower() in names for h, names in zip(header, COLUMNS, strict=True)
    )


def rows(html: str) -> list[dict]:
    """The inspections on the page, newest first, with the text of each colored part."""
    reader = _Reader()
    reader.feed(html)
    reader.close()
    if not reader.found:
        if NOTHING_YET in html:
            return []
        if TRY_LATER in html:
            raise Unavailable("the site says to try again later")
        raise PageChanged("no inspection table and no message that there are none")
    cells = [[_clean("".join(t for _, t in c)) for c in row] for row in reader.rows]
    if not cells or not _known(cells[0]):
        raise PageChanged(f"the columns are {cells[0] if cells else 'missing'}")
    out = []
    for text, row in zip(cells[1:], reader.rows[1:], strict=True):
        if len(text) != len(COLUMNS):
            raise PageChanged(f"a row has {len(text)} cells")
        out.append(
            {
                "date": text[0],
                "score": text[1],
                "city": text[2],
                "description": [[color, t] for color, s in row[3] if (t := _clean(s))],
            }
        )
    return out
