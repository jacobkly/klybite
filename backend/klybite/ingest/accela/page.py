"""The county's list and place pages -> plain fields. Text is kept as published, apart from
runs of spaces."""

from __future__ import annotations

import csv
import html
import io
import re
from datetime import datetime

from klybite.ingest.accela import clean

COLUMNS = ["Business Name", "Business Name 2", "License Number", "Address", "City", "Zip"]
ROWS_PER_PAGE = 10  # a place page shows its newest inspections, up to this many
_SPAN = re.compile(r'<span id="ctl00_PlaceHolderMain_([^"]*lbl[^"]*)"[^>]*>(.*?)</span>', re.S)
_ROW = re.compile(
    r"^(inspectionPreviousItemList_gdvPreviousInspectionList_ctl\d+_)lblInspectionID$"
)


class NotAPlacePage(ValueError):
    pass


def why_no_report(answer: bytes) -> str:
    """What the site says when it sends a web page instead of a PDF."""
    if b"No documents were found" in answer:
        return "the county has no report"
    if b"maxJsonLength" in answer:
        return "too big for the county's own site"
    return "not a PDF"


def listing(text: str) -> list[dict]:
    """The rows of the site's CSV download. The address keeps its spaces, they split it."""
    rows = csv.reader(io.StringIO(text))
    header = next(rows, [])
    if header[: len(COLUMNS)] != COLUMNS:
        raise ValueError(f"the list has other columns: {header[:10]}")
    return [dict(zip(COLUMNS, r, strict=False)) for r in rows if any(r)]


def _text(markup: str) -> str:
    return clean(html.unescape(re.sub(r"<[^>]+>", " ", markup)))


def place(page: str, permit: str) -> dict:
    """What the page says about the place, and its newest inspections, newest first."""
    spans = {k: _text(v) for k, v in _SPAN.findall(page)}
    if spans.get("foodFacilityGeneralInfo_lblLicenseeNumberValue") != permit:
        raise NotAPlacePage(f"no page for {permit}")
    rows = []
    for key, inspection_id in spans.items():
        if m := _ROW.match(key):
            day = datetime.strptime(spans[m[1] + "lblInspectionDate"], "%m/%d/%Y").date()
            rows.append(
                {
                    "id": inspection_id,
                    "date": day.isoformat(),
                    "type": spans[m[1] + "lblInspectionTypeText"],
                    "result": spans[m[1] + "lblInspectionResult"],
                }
            )
    return {
        "name": spans["lblPropertyInfo"],
        "address": spans["foodFacilityGeneralInfo_lblAddressValue"],
        "last_inspection": spans["lblLastInspectionDateValue"],
        "score": spans["lblScoreValue"],
        "grade": spans["lblGradeValue"],
        "inspections": rows,
    }
