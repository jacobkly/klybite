"""One inspection report PDF -> the items that were out of compliance. See SCHEMA.md.

`keep` picks what we need off the page and that's all we save: the inspection's number, day,
purpose and result, and which boxes are ticked for each numbered item. The notes, names, phone
numbers, email addresses and signatures never leave this file. `parse` checks what was kept.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import date, datetime

from klybite.ingest.pdf import Line

ITEMS = 56  # on a full report. A follow-up's report only has the ones that were checked again
RISK_FACTORS = 29  # items 1 to 29 are risk factors, the rest good retail practices
TICKED, EMPTY = "þ", "o"  # the form's boxes, in its symbol font
# The boxes of one item, one on each line, always in this order
BOXES = ("IN", "OUT", "COS", "OUT(Repeat)", "N/A", "N/O")
_ITEM = re.compile(rf"^({TICKED}|{EMPTY}) IN (\d{{3}}) - ")
_ID = re.compile(r" (\d+)$")
_DAY = re.compile(r" (\d{1,2}/\d{1,2}/\d{4}) ")
PURPOSES = ("Routine Inspection", "Follow-up Inspection")
RESULTS = ("Follow-Up Required", "Passed")


class Unread(ValueError):
    """The report isn't complete. The message is one of a few fixed reasons, for counting."""


@dataclass(frozen=True)
class Violation:
    item: str  # three digits
    corrected: bool  # on the spot
    repeat: bool


@dataclass(frozen=True)
class Report:
    id: str  # the same number the permit page shows
    day: date
    risk_factor: int  # violations, with each repeat counted once more
    good_practice: int
    violations: tuple[Violation, ...]


def _ending(text: str, known: tuple[str, ...]) -> str:
    """The known words in a line, so nobody's name comes along."""
    return next((k for k in known if k.lower() in text.lower()), "")


def keep(data: bytes, lines: list[Line]) -> dict:
    """What `parse` needs, ready to save as JSON."""
    out: dict = {"sha256": hashlib.sha256(data).hexdigest(), "text": bool(lines), "items": {}}
    first = [ln.text for ln in lines if ln.page == 1]
    for title, values in zip(first, first[1:], strict=False):
        if title.startswith("Facility Name") and title.endswith("Inspection ID"):
            out["id"] = m[1] if (m := _ID.search(values)) else ""
        elif title.startswith("Owner/Operator") and title.endswith("Inspection Result"):
            out["result"] = _ending(values, RESULTS)
        elif title.startswith("Inspector Name") and "Purpose of Inspection" in title:
            out["day"] = m[1] if (m := _DAY.search(values)) else ""
            out["purpose"] = _ending(values, PURPOSES)

    item, left = None, []
    for ln in lines:
        if m := _ITEM.match(ln.text):
            item, left = m[2], list(BOXES)
            out["items"][item] = []
        if not left:
            continue
        box, _, text = ln.text.partition(" ")
        # "OUT" also starts "OUT(Repeat)", so the whole first word has to be the box's name
        if box in (TICKED, EMPTY) and text.split(" ")[0] == left[0]:
            name = left.pop(0)
            if box == TICKED:
                out["items"][item].append(name)
            if not left:
                out["items"][item].append("read")  # all six boxes were there
    return out


def parse(kept: dict) -> Report:
    """Raises Unread unless every item was read whole."""
    if not kept["text"]:
        raise Unread("a picture with no text")
    if not kept.get("id") or not kept.get("day"):
        raise Unread("not the usual form")
    items = kept["items"]
    if any("read" not in boxes for boxes in items.values()):
        raise Unread("an item with boxes missing")
    if kept.get("purpose") != "Follow-up Inspection" and len(items) != ITEMS:
        raise Unread("items missing")
    if any(len({"IN", "OUT", "N/A", "N/O"} & set(boxes)) > 1 for boxes in items.values()):
        raise Unread("an item with two answers")

    found, scores = [], [0, 0]
    for item, boxes in sorted(items.items()):
        repeat = "OUT(Repeat)" in boxes
        if "OUT" in boxes or "COS" in boxes or repeat:
            found.append(Violation(item, "COS" in boxes, repeat))
            scores[int(item) > RISK_FACTORS] += 1 + repeat
    return Report(
        id=kept["id"],
        day=datetime.strptime(kept["day"], "%m/%d/%Y").date(),
        risk_factor=scores[0],
        good_practice=scores[1],
        violations=tuple(found),
    )
