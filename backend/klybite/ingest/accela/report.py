"""One inspection report PDF -> its points and violations. See SCHEMA.md for the layout.

Reading happens in two steps. `keep` picks the few printed lines we need, and those are what
we save. The inspector's notes, names, signatures and phone numbers never leave this file.
`parse` turns the kept lines into numbers and checks them against each other. The report
prints its own totals, so a report we misread doesn't add up, and then we don't use it.

A few reports are pictures, read with OCR. It mixes up characters and can't tell bold from
plain, so there a line is only kept when it has the state form's own words.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, replace
from datetime import date, datetime
from difflib import SequenceMatcher
from functools import cache
from itertools import zip_longest

from klybite.ingest import violation_codes
from klybite.ingest.accela import CODE_SET
from klybite.ingest.envision.adapter import Item
from klybite.ingest.pdf import Line

_PERMIT = re.compile(r"^Program ID: (\S+)$")
_VALUES_TITLE = "DATE TIME IN ELAPSED TIME TOTAL POINTS RED POINTS"
_VALUES = re.compile(
    r"^(?P<date>\d\d/\d\d/\d{4}) .*?(?P<total>\d+) (?P<red>\d+) (?P<repeat>\d+) (?P<id>\S+)$"
)
# The same line from a picture. Nothing but the times may sit in between.
_VALUES_OCR = re.compile(
    r"^\d\d/\d\d/\d{4} \d\d?:\d\d ?[ap]\.?m\.? (\d+ ?(hrs?|min)\.? ?)*\d+ \d+ \d+ \d+$", re.I
)
_SUM = re.compile(r"\b(Red|Blue) Points (\d+)$")
_START = "OBSERVATIONS AND CORRECTIVE ACTIONS"
_END = "Inspection Comments:"
_VIOLATION = re.compile(r"^(?P<code>\d{4}|\d{2}) (?P<title>\D.*?) (?P<points>\d+)$")
# OCR tends to miss a lone "5" at the end of the line.
_VIOLATION_OCR = re.compile(r"^(?P<code>\d{4}|\d{2}) (?P<title>\D.*?)(?: (?P<points>\d+))?$")
_TITLE_POINTS = re.compile(r"\((\d+) pts\b")  # items 17 and 21 say it in the title
LEFT = 50  # a violation's number starts left of this
WRAP = 14  # a title's next line is at most this far below
SAME_WORDS = 0.65  # share of a line's letters that have to be the state form's


class Unread(ValueError):
    """The report didn't add up. The message is one of a few fixed reasons, for counting."""


@dataclass(frozen=True)
class Violation:
    code: str  # as printed, two or four digits
    item: str  # the state form's two-digit item
    title: str
    points: int | None  # None when OCR missed it


@dataclass(frozen=True)
class Report:
    permit: str | None  # None from a picture, where it can't be trusted
    id: str  # the site's inspection ID
    day: date
    total: int
    red: int
    blue: int
    violations: tuple[Violation, ...]


def _letters(s: str) -> str:
    return re.sub(r"[^a-z]", "", s.lower())


@cache
def _wording() -> dict[str, tuple[str, ...]]:
    """Two-digit item -> the letters of the state form's text."""
    codes = next(s.codes for s in violation_codes.read().code_sets if s.code_set == CODE_SET)
    out: dict[str, tuple[str, ...]] = {}
    for c in codes:
        out[c.code[:2]] = (*out.get(c.code[:2], ()), _letters(c.official))
    return out


def _on_the_form(text: str, item: str) -> bool:
    """True for (part of) the item's title, false for somebody's note."""
    line = _letters(text)
    return bool(line) and any(
        sum(
            b.size
            for b in SequenceMatcher(None, line, w, False).get_matching_blocks()
            if b.size > 3
        )
        >= SAME_WORDS * len(line)
        for w in _wording().get(item, ())
    )


def keep(data: bytes, lines: list[Line], *, ocr: bool = False) -> dict:
    """The printed lines `parse` needs, ready to save as JSON."""
    out = {"sha256": hashlib.sha256(data).hexdigest(), "text": bool(lines)}
    first = [ln for ln in lines if ln.page == 1]
    if ocr:
        out["ocr"] = True
        if values := [ln.text for ln in first if _VALUES_OCR.match(ln.text)]:
            out["values"] = values[0]
        first = []
    for ln, after in zip_longest(first, first[1:]):
        if _PERMIT.match(ln.text):
            out["permit"] = ln.text
        elif ln.text.startswith(_VALUES_TITLE) and after:
            out["values"] = after.text
        elif m := _SUM.search(ln.text):
            out[m[1].lower()] = m[0]

    out["violations"] = []
    violation = _VIOLATION_OCR if ocr else _VIOLATION
    inside, last = False, None
    for ln in lines:
        if ocr and ln.page > 1:
            inside = True  # it misses the heading, and `_on_the_form` keeps the rest out
        if ln.text.startswith(_START):
            inside = True
        elif ln.text.startswith(_END):
            break
        elif not inside or ln.bold is False:
            last = None
        elif ln.x0 < LEFT and (m := violation.match(ln.text)):
            item, last = m["code"][:2], None
            if not ocr or _on_the_form(m["title"], item):
                out["violations"].append(ln.text)
                last = ln
        elif (
            last
            and ln.page == last.page
            and ln.x0 >= LEFT
            and ln.top - last.top < WRAP
            and (not ocr or _on_the_form(ln.text, item))
        ):
            out["violations"][-1] += "\n" + ln.text
            last = ln
        else:
            last = None
    return out


def _day(printed: str) -> date:
    try:
        return datetime.strptime(printed, "%m/%d/%Y").date()
    except ValueError as e:  # OCR can read a 0 as an 8
        raise Unread("not the usual form") from e


def _violation(printed: str) -> Violation:
    head, *rest = printed.split("\n")
    m = _VIOLATION_OCR.match(head)
    title = re.sub(r"\s+", " ", " ".join([m["title"], *rest]))
    return Violation(m["code"], m["code"][:2], title, int(m["points"]) if m["points"] else None)


def printed(kept: dict) -> list[Violation]:
    """The violations as they're printed, nothing checked."""
    return [_violation(v) for v in kept.get("violations", ())]


def _fill(v: Violation, known: dict[str, Item]) -> Violation:
    """Points OCR missed, when the form leaves only one answer. The totals still check it."""
    if v.points is None and v.item in known:
        if said := _TITLE_POINTS.search(v.title):
            return replace(v, points=int(said[1]))
        if len(known[v.item].points) == 1:
            return replace(v, points=int(known[v.item].points[0]))
    return v


def parse(kept: dict, known: dict[str, Item]) -> Report:
    """Raises Unread unless every number on the report agrees with the others."""
    if not kept["text"]:
        raise Unread("a picture with no text")
    ocr = kept.get("ocr", False)
    permit = _PERMIT.match(kept.get("permit", ""))
    values = _VALUES.match(kept.get("values", ""))
    sums = {k: _SUM.search(kept.get(k, "")) for k in ("red", "blue")}
    if not values or not (ocr or (permit and all(sums.values()))):
        raise Unread("not the usual form")
    total, red = int(values["total"]), int(values["red"])
    # OCR reads the two sums in the corner as "i)", so there the violations check the total.
    blue = total - red if ocr else int(sums["blue"][2])
    if blue < 0 or red + blue != total or not (ocr or int(sums["red"][2]) == red):
        raise Unread("the totals disagree")

    found = tuple(_fill(v, known) for v in printed(kept))
    for v in found:
        if v.item not in known or v.points not in known[v.item].points:
            raise Unread("points the state form doesn't have")
    for severity, expected in (("critical", red), ("non_critical", blue)):
        if sum(v.points for v in found if known[v.item].severity == severity) != expected:
            raise Unread("the violations don't add up")
    return Report(
        permit=None if ocr else permit[1],
        id=values["id"],
        day=_day(values["date"]),
        total=total,
        red=red,
        blue=blue,
        violations=found,
    )
