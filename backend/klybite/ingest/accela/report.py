"""One inspection report PDF -> its points and violations. See SCHEMA.md for the layout.

Reading happens in two steps. `keep` picks the few printed lines we need, and those are what
we save. The inspector's notes, names, signatures and phone numbers never leave this file.
`parse` turns the kept lines into numbers and checks them against each other. The report
prints its own totals, so a report we misread doesn't add up, and then we don't use it.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import date, datetime
from itertools import zip_longest

from klybite.ingest.envision.adapter import Item
from klybite.ingest.pdf import Line

_PERMIT = re.compile(r"^Program ID: (\S+)$")
_VALUES_TITLE = "DATE TIME IN ELAPSED TIME TOTAL POINTS RED POINTS"
_VALUES = re.compile(
    r"^(?P<date>\d\d/\d\d/\d{4}) .*?(?P<total>\d+) (?P<red>\d+) (?P<repeat>\d+) (?P<id>\S+)$"
)
_SUM = re.compile(r"\b(Red|Blue) Points (\d+)$")
_START = "OBSERVATIONS AND CORRECTIVE ACTIONS"
_END = "Inspection Comments:"
_VIOLATION = re.compile(r"^(?P<code>\d{4}|\d{2}) (?P<title>\D.*?) (?P<points>\d+)$")
LEFT = 50  # a violation's number starts left of this
WRAP = 14  # a title's next line is at most this far below


class Unread(ValueError):
    """The report didn't add up. The message is one of a few fixed reasons, for counting."""


@dataclass(frozen=True)
class Violation:
    code: str  # as printed, two or four digits
    item: str  # the state form's two-digit item
    title: str
    points: int


@dataclass(frozen=True)
class Report:
    permit: str
    day: date
    total: int
    red: int
    blue: int
    violations: tuple[Violation, ...]


def keep(data: bytes, lines: list[Line]) -> dict:
    """The printed lines `parse` needs, ready to save as JSON."""
    out = {"sha256": hashlib.sha256(data).hexdigest(), "text": bool(lines)}
    first = [ln for ln in lines if ln.page == 1]
    for ln, after in zip_longest(first, first[1:]):
        if _PERMIT.match(ln.text):
            out["permit"] = ln.text
        elif ln.text.startswith(_VALUES_TITLE) and after:
            out["values"] = after.text
        elif m := _SUM.search(ln.text):
            out[m[1].lower()] = m[0]

    out["violations"] = []
    inside, last = False, None
    for ln in lines:
        if ln.text.startswith(_START):
            inside = True
        elif ln.text.startswith(_END):
            break
        elif not inside or not ln.bold:
            last = None
        elif ln.x0 < LEFT and _VIOLATION.match(ln.text):
            out["violations"].append(ln.text)
            last = ln
        elif last and ln.page == last.page and ln.x0 >= LEFT and ln.top - last.top < WRAP:
            out["violations"][-1] += "\n" + ln.text
            last = ln
        else:
            last = None
    return out


def _violation(printed: str) -> Violation:
    head, *rest = printed.split("\n")
    m = _VIOLATION.match(head)
    title = re.sub(r"\s+", " ", " ".join([m["title"], *rest]))
    return Violation(m["code"], m["code"][:2], title, int(m["points"]))


def parse(kept: dict, known: dict[str, Item]) -> Report:
    """Raises Unread unless every number on the report agrees with the others."""
    if not kept["text"]:
        raise Unread("a picture with no text")
    permit = _PERMIT.match(kept.get("permit", ""))
    values = _VALUES.match(kept.get("values", ""))
    sums = {k: _SUM.search(kept.get(k, "")) for k in ("red", "blue")}
    if not (permit and values and all(sums.values())):
        raise Unread("not the usual form")
    total, red = int(values["total"]), int(values["red"])
    blue = int(sums["blue"][2])
    if int(sums["red"][2]) != red or red + blue != total:
        raise Unread("the totals disagree")

    found = tuple(_violation(v) for v in kept["violations"])
    for v in found:
        if v.item not in known or v.points not in known[v.item].points:
            raise Unread("points the state form doesn't have")
    for severity, printed in (("critical", red), ("non_critical", blue)):
        if sum(v.points for v in found if known[v.item].severity == severity) != printed:
            raise Unread("the violations don't add up")
    return Report(
        permit=permit[1],
        day=datetime.strptime(values["date"], "%m/%d/%Y").date(),
        total=total,
        red=red,
        blue=blue,
        violations=found,
    )
