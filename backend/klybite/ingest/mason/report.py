"""One inspection report PDF -> its totals and violations. See SCHEMA.md for the layout.

`read` picks what we need off the first page, and that's all we save. The second page has the
inspector's notes and people's names. It's never looked at.

`violations` checks the numbers against each other. The form prints its own red and blue
totals, so a report we misread doesn't add up.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from decimal import Decimal
from itertools import product

from klybite.ingest import pdf
from klybite.ingest.envision.adapter import Item

ITEMS = 50
_TOTAL = re.compile(r"Total Points: *(\d+)")
_NUMBER = re.compile(r"\d{1,2}")
_ANSWERS = {"IN", "OUT", "NA", "NO"}
_EXTRA = {"CDI", "R"}  # corrected during inspection, repeat


class Unread(ValueError):
    """Not a report we know. The message is one of a few fixed reasons, for counting."""


@dataclass(frozen=True)
class Violation:
    item: str  # the state form's two-digit item
    title: str  # as printed
    points: Decimal | None


def _sums(rows: list[list[str]]) -> dict[str, int]:
    """The form's own totals: `Total Points: 18` on top, `Red Points | 5` and
    `Blue Points | 13` under each part."""
    out = {}
    for row in rows:
        for cell, after in zip(row, [*row[1:], ""], strict=True):
            if found := _TOTAL.fullmatch(cell):
                out["Total Points"] = int(found[1])
            elif cell in ("Red Points", "Blue Points") and after.isdigit():
                out[cell] = int(after)
    return out


def _form(rows: list[list[str]]) -> dict[str, dict]:
    """Item number -> its answer, marks and title. A row holds one item from each half of the
    form: number, answer, title, marks, points."""
    out: dict[str, dict] = {}
    for cells in rows:
        n = 0
        while n < len(cells):
            start, n = n, n + 1
            if not _NUMBER.fullmatch(cells[start]):
                continue
            marks = []
            while n < len(cells) and cells[n] in _ANSWERS:
                marks.append(cells[n])
                n += 1
            if n == len(cells) or not cells[n][0].isalpha():
                continue
            title, n = cells[n], n + 1
            while n < len(cells) and cells[n] in _EXTRA:
                marks.append(cells[n])
                n += 1
            printed = None  # blank on some items that carry one of two values
            if n < len(cells) and _NUMBER.fullmatch(cells[n]):
                printed, n = int(cells[n]), n + 1
            item = cells[start].zfill(2)
            if item in out:
                raise Unread("an item is there twice")
            out[item] = {"marks": marks, "title": title, "printed": printed}
    return out


def read(data: bytes) -> dict:
    """What we keep of a report, ready to save as JSON. Raises Unread or pdf.Unreadable."""
    if not any(ln.page == 1 for ln in pdf.lines(data)):
        raise Unread("a picture with no text")
    cells = [
        [text for c in row if (text := " ".join(c.split()))]
        for table in pdf.tables(data, 1)
        for row in table
    ]
    sums, form = _sums(cells), _form(cells)
    if len(sums) != 3 or len(form) != ITEMS:
        raise Unread("not the usual form")
    return {
        "sha256": hashlib.sha256(data).hexdigest(),
        "total": sums["Total Points"],
        "red": sums["Red Points"],
        "blue": sums["Blue Points"],
        # Small problems fixed on the spot are often marked CDI and not OUT.
        "marked": [
            {"item": k, **v} for k, v in sorted(form.items()) if {"OUT", *_EXTRA} & set(v["marks"])
        ],
    }


def _points(marked: dict, item: Item) -> tuple[Decimal, ...]:
    """What the item can have cost. The county's form printed other points than the state's
    on a few items for a while, so what's printed on the report counts. An item with two
    values can have either."""
    if not marked["printed"]:
        return item.points
    printed = Decimal(marked["printed"])
    return (printed, *(p for p in item.points if p != printed)) if item.points[1:] else (printed,)


def violations(kept: dict, known: dict[str, Item]) -> list[Violation] | None:
    """The violations with their points, or None when they don't explain both totals."""
    if kept["red"] + kept["blue"] != kept["total"]:
        return None
    everything = kept["marked"]
    out_only = [m for m in everything if "OUT" in m["marks"]]
    for marked in (everything, out_only):
        found = [known[m["item"]] for m in marked]
        for points in product(*map(_points, marked, found)):
            red = sum(p for i, p in zip(found, points, strict=True) if i.severity == "critical")
            if red == kept["red"] and sum(points) == kept["total"]:
                return [
                    Violation(m["item"], m["title"], p) for m, p in zip(marked, points, strict=True)
                ]
    return None
