"""The site's pages -> plain fields. Nothing is interpreted here.

Three pages matter: the search result (every place), a place's page (its inspections with the
scores) and an inspection's page (its violations). The inspector's comment, the phone number
and anything else about a person is left behind.
"""

from __future__ import annotations

import html
import re
from datetime import datetime

ID = r"[0-9A-F]{32}"
_FOUND = re.compile(r"([\d,]+) documents? found", re.I)
_LISTED = re.compile(
    rf"RestrictToCategory=({ID})'[^>]*>([^<]*)</A>.*?RestrictToCategory=\1>([^<]*)</A>", re.S
)
_ROW = re.compile(r"<DIV class='gt row'\s*>(.*?</DIV>)</DIV>", re.S)
_CELL = re.compile(r"<DIV class='gt column(\d)'[^>]*>(.*?)</DIV>", re.S)
_VISIT = re.compile(rf"pUNID=({ID})")
_FIELD = re.compile(r"<TD>([^<]+)</TD><TD(?: COLSPAN=2)?>([^<]*)</TD>")
# A violation starts at its code and runs to the next one. Idaho Falls leaves cells out that
# Pocatello has, so each one is read on its own and can't run into the next.
_STARTS = "<TD ALIGN=center CLASS=bS>"
_VIOLATION = re.compile(r"([^<]*)</TD>.*?<I>(.*?)</I>.*?<TR><TD>(.*?)</TD>", re.S)
RISK_FACTOR = "RISK FACTOR/INTERVENTION"
RISK_FACTORS = "Risk Factor/Intervention (RFI) Violations"  # how many there are


class PageChanged(ValueError):
    """The page isn't laid out the way we know."""


def _text(markup: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", markup)).split())


def listing(page: str) -> dict[str, dict]:
    """Place ID -> its name and address, from a search result."""
    found = _FOUND.search(page)
    if not found:
        raise PageChanged("the search result doesn't say how many places it found")
    out = {
        pid: {"name": _text(name), "address": _text(address)}
        for pid, name, address in _LISTED.findall(page)
    }
    if len(out) != int(found[1].replace(",", "")):
        raise PageChanged(f"the search found {found[1]} places and {len(out)} could be read")
    return out


def inspections(page: str) -> list[dict]:
    """The inspections on a place's page, newest first, every field as published."""
    if "ID='vwTbl'" not in page:
        raise PageChanged("no table of inspections")
    out = []
    for row in _ROW.findall(page):
        cells = {int(n): _text(c) for n, c in _CELL.findall(row)}
        if not cells:  # the header
            continue
        visit = _VISIT.search(row)
        if not visit or set(cells) != {1, 2, 3, 4, 5}:
            raise PageChanged(f"an inspection with other cells: {cells}")
        out.append(
            {
                "id": visit[1],
                "type": cells[1],
                "date": datetime.strptime(cells[2], "%m/%d/%Y").date().isoformat(),
                "violations": cells[3],
                "score_rf": cells[4],
                "score_grp": cells[5],
            }
        )
    return out


def _violations(page: str) -> list[dict]:
    out = []
    for row in page.split(_STARTS)[1:]:
        if row.startswith("<B>"):  # the header
            continue
        if not (found := _VIOLATION.match(row)):
            raise PageChanged("a violation that isn't laid out the way we know")
        code, text, risk = map(_text, found.groups())
        out.append({"code": code, "text": text, "risk": risk == RISK_FACTOR})
    return out


def report(page: str) -> dict:
    """The type of place, and the violations of one inspection."""
    fields = {_text(k): _text(v) for k, v in _FIELD.findall(page)}
    if "Inspection Date" not in fields:
        raise PageChanged("no inspection on this page")
    violations = _violations(page)
    # Their count is now and then one lower than their own list, and never higher
    stated, listed = fields.get(RISK_FACTORS, "0"), sum(v["risk"] for v in violations)
    if not stated.isdigit() or listed < int(stated):
        raise PageChanged(f"the page says {stated!r} risk factors and {listed} could be read")
    return {"place_type": fields.get("Establishment Type:", ""), "violations": violations}
