"""Read the tables out of the look-up page. Text only, nothing is interpreted here.

Each place is a line of text with a table under it. The page is pasted together from a word
processor, so the text is wrapped in many layers of tags that mean nothing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

COLUMNS = (
    "Permit Type",
    "Inspection Date",
    "Red Points",
    "Blue Points",
    "Total Points",
    "Deficiencies",
    "Inspection Notes",
)
# These start a new line. Any other tag can sit in the middle of a word.
_BLOCKS = {"p", "div", "br", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th"}
_SILENT = {"script", "style"}


class PageChanged(Exception):
    """The page isn't laid out the way we know."""


@dataclass
class Table:
    heading: list[str]  # the lines between the table before and this one
    rows: list[list[str]] = field(default_factory=list)


def _lines(parts: list[str]) -> list[str]:
    text = "".join(parts).replace("\u200b", "")
    lines = (re.sub(r"[^\S\n]+", " ", s).strip() for s in text.split("\n"))
    return [s for s in lines if s]


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tables: list[Table] = []
        self.depth = self.silent = 0
        self.text: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in _SILENT:
            self.silent += 1
        elif tag == "table":
            self.depth += 1
            if self.depth == 1:
                self.tables.append(Table(_lines(self.text)))
                self.text = []
        elif self.depth == 1 and tag == "tr":
            self.tables[-1].rows.append([])
        elif self.depth == 1 and tag in ("td", "th"):
            self.text = []
        elif tag in _BLOCKS:
            self.text.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in _SILENT:
            self.silent = max(0, self.silent - 1)
        elif tag == "table":
            self.depth = max(0, self.depth - 1)
            if self.depth == 0:
                self.text = []
        elif self.depth == 1 and tag in ("td", "th"):
            if self.tables[-1].rows:
                self.tables[-1].rows[-1].append(" ".join(_lines(self.text)))
            self.text = []
        elif tag in _BLOCKS:
            self.text.append("\n")

    def handle_data(self, data: str) -> None:
        # A line break in the HTML is only a space.
        if not self.silent:
            self.text.append(re.sub(r"\s+", " ", data))


def tables(html: str) -> list[Table]:
    reader = _Reader()
    reader.feed(html)
    reader.close()
    return reader.tables
