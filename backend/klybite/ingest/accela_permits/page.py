"""The list, permit pages and file lists -> plain fields, as published. The inspector's name
on each inspection is left behind."""

from __future__ import annotations

import csv
import html
import io
import re
from datetime import datetime

from klybite.ingest.accela.page import NotAPlacePage, _text

COLUMNS = ["Record Number", "Record Type", "Project Name", "Address", "Expiration Date", "Status"]
_FIELD = re.compile(r'<span id="ctl00_PlaceHolderMain_(lbl\w+)"[^>]*>(.*?)</span>', re.S)
_ROW = re.compile(r'<tr[^>]*class="[^"]*InspectionListRow[^"]*".*?</table>', re.S)
_SPAN = re.compile(r"<span style=[^>]*>(.*?)</span>", re.S)
_KIND = re.compile(r"^(.*) \((\d+)\)$")
_DONE = re.compile(r"\bon (\d\d/\d\d/\d{4}) at\b")
_BOOKED = re.compile(r"^(\d\d/\d\d/\d{4}|TBD) at .*\bScheduled$", re.I)
_TOTAL = re.compile(r"\bCompleted \((\d+)\)")
_NEXT = re.compile(
    r'href="javascript:__doPostBack\(&#39;([^&]*gvListCompleted[^&]*)&#39;[^>]*>Next &gt;</a>'
)
_FILE = re.compile(
    r'href="javascript:__doPostBack\(&#39;([^&]*lnkFileName)&#39;.*?_lblName">(.*?)</span>', re.S
)
# Only the typed reports. Others in the list are scans of handwritten ones, and permits.
REPORT = re.compile(r"^SEP_INSPECTIONREPORT_\w+\.PDF$", re.I)


def listing(text: str, statuses: tuple[str, ...]) -> list[dict]:
    """One row for each permit of an open place. The download repeats a few rows."""
    rows = csv.reader(io.StringIO(text))
    header = next(rows, [])
    if header[: len(COLUMNS)] != COLUMNS:
        raise ValueError(f"the list has other columns: {header[:10]}")
    out = {}
    for row in rows:
        place = dict(zip(COLUMNS, row, strict=False))
        if place.get("Status") in statuses:
            out[place["Record Number"]] = place
    return list(out.values())


def permit(page: str, number: str) -> dict:
    fields = {k: _text(v) for k, v in _FIELD.findall(page)}
    if fields.get("lblPermitNumber") != number:
        raise NotAPlacePage(f"no page for {number}")
    return {"type": fields.get("lblPermitType", ""), "status": fields.get("lblRecordStatus", "")}


def finished(page: str) -> int:
    """How many finished inspections the permit has. A page only shows five of them."""
    if not (m := _TOTAL.search(page)):
        raise NotAPlacePage("no list of inspections")
    return int(m[1])


def next_button(page: str) -> str | None:
    """The button for the next five, or None on the last page."""
    return html.unescape(m[1]) if (m := _NEXT.search(page)) else None


def inspections(page: str) -> list[dict]:
    """The finished inspections on this page. Booked ones are left out."""
    out = []
    for row in _ROW.findall(page):
        result, kind, *rest = [_text(s) for s in _SPAN.findall(row)] + ["", ""]
        if _BOOKED.match(result):
            continue
        named, day = _KIND.match(kind), _DONE.search(rest[0])
        if not named or not day:
            # Never the row itself, which names the inspector
            raise NotAPlacePage("an inspection that isn't laid out the way we know")
        out.append(
            {
                "id": named[2],
                "type": named[1],
                "date": datetime.strptime(day[1], "%m/%d/%Y").date().isoformat(),
                "result": result,
            }
        )
    return out


def reports(page: str) -> dict[str, str]:
    """File name of each typed report -> the button that opens it."""
    if "gdvAttachmentList" not in page:
        raise NotAPlacePage("no list of files")
    files = {_text(name): html.unescape(button) for button, name in _FILE.findall(page)}
    return {name: button for name, button in files.items() if REPORT.match(name)}
