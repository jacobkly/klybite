"""Read the places and inspections out of the county's page. Text only, nothing is
interpreted here.

Each place is an <article> with its name, its town, sometimes a kind, and a table with a row
for each inspection. Every violation is a colored <span>, red for high risk and blue for low.
The page ends with a second copy of everything for printing, outside the articles, left alone.
"""

from __future__ import annotations

import re
from html.parser import HTMLParser

from klybite.ingest.small import SourceShapeChanged

# The score cells repeat their column's name for phones, so a moved column can't go unnoticed
LABELS = {
    2: "Total Inspection Score:",
    3: "High Risk Inspection Score:",
    4: "Low Risk Inspection Score:",
}
CELLS = 7  # date, type, the three scores, violations, notes
DATE, TYPE, TOTAL, RED, BLUE, VIOLATIONS, NOTES = range(CELLS)


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.places: list[dict] = []
        self.part: str | None = None  # which line of the place's header we're in
        self.in_place = False
        self.in_body = False
        self.color: str | None = None

    def handle_starttag(self, tag: str, attrs) -> None:
        a = dict(attrs)
        look = (a.get("class") or "").split()
        if tag == "article" and "establishment" in look:
            self.places.append({"id": None, "name": "", "where": "", "kind": "", "rows": []})
            self.in_place = True
        elif not self.in_place:
            return
        elif tag == "button" and a.get("data-entry"):
            self.places[-1]["id"] = a["data-entry"]
        elif tag == "tbody":
            self.in_body = True
        elif self.in_body and tag == "tr":
            self.places[-1]["rows"].append([])
        elif self.in_body and tag == "td" and self.places[-1]["rows"]:
            self.places[-1]["rows"][-1].append([])
        elif self.in_body and tag == "span" and self.color is None:
            self.color = next((c for c in ("red", "blue") if c in look), None)
            if self.color:
                self._cell().append([self.color, ""])
        elif tag == "p" and not self.in_body and not self.places[-1]["rows"]:
            parts = {"h5": "name", "sm": "where", "xs": "kind"}
            self.part = next((parts[c] for c in look if c in parts), None)
        elif tag == "table":
            self.part = None

    def handle_endtag(self, tag: str) -> None:
        if tag == "article":
            self.in_place = self.in_body = False
        elif tag == "tbody":
            self.in_body = False
        elif tag == "p":
            self.part = None
        elif tag == "td":
            self.color = None
        elif tag == "span" and self.color and self._cell()[-1][1].strip():
            # The label for phones sits in a span of its own inside the colored one
            if _clean(self._cell()[-1][1]) not in LABELS.values():
                self.color = None

    def _cell(self) -> list:
        rows = self.places[-1]["rows"]
        if not rows or not rows[-1]:
            raise SourceShapeChanged("text outside of a cell")
        return rows[-1][-1]

    def handle_data(self, data: str) -> None:
        if self.in_body:
            rows = self.places[-1]["rows"]
            if self.color:
                self._cell()[-1][1] += data
            elif rows and rows[-1] and data.strip():
                rows[-1][-1].append([None, data])
        elif self.part:
            self.places[-1][self.part] += data


def _row(cells: list) -> dict:
    if len(cells) != CELLS:
        raise SourceShapeChanged(f"a row has {len(cells)} cells")
    text = [_clean(" ".join(t for _, t in c)) for c in cells]
    for i, label in LABELS.items():
        if not text[i].startswith(label):
            raise SourceShapeChanged(f"no {label!r} in column {i + 1}: {text}")
    return {
        "date": text[DATE],
        "type": text[TYPE],
        "total": text[TOTAL].removeprefix(LABELS[TOTAL]).strip(),
        "red": text[RED].removeprefix(LABELS[RED]).strip(),
        "blue": text[BLUE].removeprefix(LABELS[BLUE]).strip(),
        "violations": [[color, _clean(t)] for color, t in cells[VIOLATIONS] if _clean(t)],
        "notes": text[NOTES],
    }


def places(html: str) -> list[dict]:
    """Every place on the page with its rows, as published."""
    reader = _Reader()
    reader.feed(html)
    reader.close()
    out = []
    for p in reader.places:
        if not p["id"] or not _clean(p["name"]):
            raise SourceShapeChanged("a place has no ID or no name")
        head = {k: _clean(p[k]) for k in ("id", "name", "where", "kind")}
        out.append(head | {"rows": [_row(r) for r in p["rows"]]})
    return out
