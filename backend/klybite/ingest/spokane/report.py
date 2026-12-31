"""Lines of the PDF -> places with their inspections, as printed. See SCHEMA.md.

The report is a plain list, and every line is one of a few kinds. A line that fits none of
them is counted instead of guessed at.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

from klybite.ingest.pdf import Line
from klybite.ingest.small import SourceShapeChanged

TITLE = "Food Inspection Violations"
ADDRESS_X = 311.0  # where the address column starts
_PERIOD = re.compile(r"\d{1,2}/\d{1,2}/\d{4} to \d{1,2}/\d{1,2}/\d{4}")
_VISIT = re.compile(r"Inspection Date: (\d{1,2}/\d{1,2}/\d{4})(?: (.+))?")
_VIOLATION = re.compile(r"(\d{2}) (\S.*)")
_LEFT = (70.0, 72.0)  # names and dates
_INDENTED = (79.0, 82.0)  # violations


@dataclass
class Visit:
    date: str
    type: str
    violations: list[tuple[str, str]] = field(default_factory=list)  # (item number, text)


@dataclass
class Heading:
    name: str
    address: str
    visits: list[Visit] = field(default_factory=list)


@dataclass
class Report:
    period: str
    places: list[Heading]
    unknown: Counter  # lines that fit nothing


def _at(line: Line, edges: tuple[float, float]) -> bool:
    return edges[0] <= line.x0 <= edges[1]


def _columns(line: Line) -> bool:
    """The "Facility Address" row on top of every page, with the address where we expect it."""
    if line.text != "Facility Address":
        return False
    # Off to either side, a long name or an address would be cut in the wrong place
    if line.cut(ADDRESS_X - 5)[1] != "Address" or line.cut(ADDRESS_X + 5)[1] == "Address":
        raise SourceShapeChanged("the address column moved")
    return True


def read(lines: list[Line]) -> Report:
    start = next((i for i, ln in enumerate(lines) if _columns(ln)), None)
    letterhead = lines[: start or 0]
    period = next((ln.text for ln in letterhead if _PERIOD.fullmatch(ln.text)), None)
    if period is None or TITLE not in [ln.text for ln in letterhead]:
        raise SourceShapeChanged("this isn't the food inspection report we know")

    report = Report(period, [], Counter())
    visit: Visit | None = None
    for ln in lines[start:]:
        if _columns(ln) or ln.text == "Violations" or ln.text.startswith("Report Date: "):
            continue
        if _at(ln, _LEFT) and (m := _VISIT.fullmatch(ln.text)) and report.places:
            visit = Visit(m[1], m[2] or "")
            report.places[-1].visits.append(visit)
        elif _at(ln, _INDENTED) and (m := _VIOLATION.fullmatch(ln.text)) and visit:
            visit.violations.append((m[1], m[2]))
        elif _at(ln, _LEFT) and all(cells := ln.cut(ADDRESS_X)):
            visit = None  # so nothing can land on the place before
            report.places.append(Heading(*cells))
        else:
            report.unknown[ln.text[:60]] += 1
    return report
