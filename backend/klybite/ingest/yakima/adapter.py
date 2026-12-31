"""The report's rows -> staged records. See SCHEMA.md for the source shape.

Points and violations are typed by hand into one comment. What can't be read is left empty,
never guessed at. The whole comment only stays in the raw copy.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from itertools import product

from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation
from klybite.ingest.thurston.matches import Matches
from klybite.ingest.yakima import CODE_SET
from klybite.ingest.yakima.client import ReportChanged
from klybite.ingest.yakima.place import Place, read

MIN_ROWS = 500  # there were 1,239 in December 2026
MAX_UNREADABLE = 0.05
MAX_AGE = timedelta(days=90)  # results are added once a month

TYPES = {
    "routine inspection": "routine",
    "catering routine inspection": "routine",
    "follow up inspection": "follow_up",
    "follow-up inspection": "follow_up",
    "follow-up": "follow_up",
    "compliance inspection": "follow_up",
    "food-borne inspection": "complaint",
    "8-week inspection": "other",
    "mobile inspection": "other",
    "commissary inspection": "other",
    "other inspection": "other",
}
RESULTS = {
    "passed": "pass",
    "failed": "fail",
    "compliance required": "conditional",
    "re-inspection required": "conditional",
    "photo verification required": "conditional",
    "complete": "unknown",
}
# "25/30 - 16. Improper cooling": red points, then all points
_POINTS = re.compile(
    r"(?:re-?inspection (?:failed|passed)\W*)?(\d{1,3}) ?/ ?(\d{1,3})\b[\s.:-]*", re.I
)
_CLEAN = re.compile(r"no violations? (?:were )?(?:observed|noted|found)\b", re.I)
# "17. Improper", "#17 - Improper" or "17 Improper", but not "48 hours", "41F" or "level 2"
_ITEM = re.compile(
    r"(?<![\w/$#-])(?<!\d\.)(?<![Ll]evel )"
    r"(?:#\s?(\d{1,2})(?!\d)|(\d{1,2})(?=\s?[.):,]|\s-|\s[A-Z][a-z]))"
    r"[\s.):,-]*(?=[A-Za-z\"'(])"
)
_POOL = re.compile(r"\d{4} - |.*\bchlorine levels\b", re.I)
_TRUCK = re.compile(
    r"\((?:mobile|food truck)\)|\bfood truck\b|\bloncheras?\b|\b[A-Z]\d{5}[A-Z]\b", re.I
)


@dataclass
class Quality:
    """What didn't fit. `unreadable` rows count toward stopping the pull."""

    rows: int = 0
    unreadable: int = 0
    skipped: Counter = field(default_factory=Counter)  # reason -> rows left out
    points_blank: int = 0
    items_unexplained: int = 0
    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))

    def as_dict(self) -> dict:
        return {
            "rows_unreadable": self.unreadable,
            "rows_skipped": dict(self.skipped),
            "points_blank": self.points_blank,
            "points_unexplained": self.items_unexplained,
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
        }


@dataclass(frozen=True)
class Pull:
    staged: list[StagedEstablishment]
    raw_records: list[tuple[str, dict]]
    quality: Quality

    @property
    def keys(self) -> set[str]:
        return {e.source_business_id for e in self.staged}


@dataclass(frozen=True)
class _Row:
    place: Place
    key: str
    day: date
    cells: dict[str, str | None]

    @property
    def type(self) -> str:
        return _tidy(self.cells["type"])


def _tidy(s: str | None) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def _day(text: str | None) -> date | None:
    try:
        return date.fromisoformat((text or "")[:10])
    except ValueError:
        return None


def _split(text: str, known: dict[str, Item]) -> list[tuple[str, str]]:
    """(two digit item, its text) for each "16. Improper cooling" in a comment."""
    found = [m for m in _ITEM.finditer(text) if (m[1] or m[2]).zfill(2) in known]
    ends = [m.start() for m in found[1:]] + [len(text)] * bool(found)
    return [
        ((m[1] or m[2]).zfill(2), text[m.end() : end].strip(" ,;-"))
        for m, end in zip(found, ends, strict=True)
    ]


def _explain(found: list[Item], red: Decimal, blue: Decimal) -> list[Decimal] | None:
    """The points for each item, when the state form explains both numbers exactly."""
    for points in product(*(i.points for i in found)):
        by_color = {"critical": Decimal(0), "non_critical": Decimal(0)}
        for item, p in zip(found, points, strict=True):
            by_color[item.severity] += p
        if by_color == {"critical": red, "non_critical": blue}:
            return list(points)
    return None


def _numbers(
    a: Decimal, b: Decimal, found: list[Item]
) -> tuple[Decimal | None, Decimal | None, list[Decimal] | None]:
    """(red points, blue points, points for each item) from "a/b".

    Nearly always that's red points, then the total. Now and then it's typed as red/blue or
    total/red, and that reading is only used when the items add up to it exactly.
    """
    for red, blue in ((a, b - a), (a, b), (b, a - b)):
        if (points := _explain(found, red, blue)) is not None:
            return red, blue, points
    return (a, b - a, None) if a <= b else (None, None, None)


def _inspection(iid: str, row: _Row, known: dict[str, Item], quality: Quality) -> StagedInspection:
    text = _tidy(row.cells["comments"])
    numbers = _POINTS.match(text)
    split = _split(text[numbers.end() :] if numbers else text, known)
    found = [known[code] for code, _ in split]
    red = blue = points = None
    if numbers:
        red, blue, points = _numbers(Decimal(numbers[1]), Decimal(numbers[2]), found)
    elif _CLEAN.match(text) and not split:
        red, blue, points = Decimal(0), Decimal(0), []
    total = None if red is None else red + blue
    if total is None:
        quality.points_blank += 1
    elif total == 0:  # "0/0 6. Corrected" is about last time
        split, found, points = [], [], []
    elif points is None:
        quality.items_unexplained += 1

    seen: Counter = Counter()
    violations = []
    for (code, words), item, p in zip(split, found, points or [None] * len(split), strict=True):
        seen[code] += 1
        violations.append(
            StagedViolation(
                source_violation_id=code if seen[code] == 1 else f"{code}-{seen[code]}",
                severity=item.severity,
                points=p,
                native_code=code,
                original_text=words,
                record_id=iid,
            )
        )
    kind, result = TYPES.get(row.type.lower()), _tidy(row.cells["result"])
    normalized = RESULTS.get(result.lower())
    if kind is None:
        quality.unknown["inspection_type"][row.type] += 1
    if normalized is None:
        quality.unknown["result"][result] += 1
    return StagedInspection(
        source_inspection_id=iid,
        inspection_date=row.day,
        inspection_type=kind or "other",
        native_inspection_type=row.type or None,
        score=total,
        score_direction="lower_better",
        red_points=red,
        blue_points=blue,
        native_result=result or None,
        result_normalized=normalized or "unknown",
        closed_business=None,  # the report has no field for closures
        record_ids=(iid,),
        violations=tuple(violations),
    )


def _rows(table: list[dict], as_of: date, matches: Matches, quality: Quality) -> list[_Row]:
    seen = set()
    out = []
    for cells in table:
        quality.rows += 1
        place = read(cells["name"], cells["address"], cells["city"])
        day = _day(cells["date"])
        same = tuple(cells.items())
        reason = (
            "no name" if place is None
            else "no usable date" if day is None or day > as_of
            else "repeated" if same in seen
            else "a pool" if _POOL.match(_tidy(cells["comments"]))
            else None
        )  # fmt: skip
        seen.add(same)
        if reason:
            quality.skipped[reason] += 1
            quality.unreadable += reason in ("no name", "no usable date")
        else:
            out.append(_Row(place, matches.key(place.key), day, cells))
    return out


def _check(rows: list[_Row], quality: Quality, as_of: date) -> None:
    if quality.unreadable > MAX_UNREADABLE * quality.rows:
        raise ReportChanged(f"{quality.unreadable} of {quality.rows} rows can't be read")
    if len(rows) < MIN_ROWS:
        raise ReportChanged(f"only {len(rows)} inspections in the table")
    newest = max(r.day for r in rows)
    if as_of - newest > MAX_AGE:
        raise ReportChanged(f"the newest inspection is from {newest}")


def _is_truck(visits: list[_Row]) -> bool:
    """Trucks have no field of their own, only a kind of inspection or a hint in the name."""
    if any(r.type.lower() == "mobile inspection" for r in visits):
        return True
    names = [r.place.name for r in visits]
    return any(_TRUCK.search(n) and "restaurant" not in n.lower() for n in names)


def parse(table: list[dict], as_of: date, matches: Matches) -> Pull:
    """Raises ReportChanged when the table can't be trusted, so nothing of it is stored."""
    known = items(CODE_SET)
    quality = Quality()
    rows = _rows(table, as_of, matches, quality)
    _check(rows, quality, as_of)

    by_place: dict[str, list[_Row]] = defaultdict(list)
    for r in rows:
        by_place[r.key].append(r)
    staged = []
    raw_records = []
    for key, visits in sorted(by_place.items()):
        # A routine inspection first, so a second one that day can't take over its ID
        visits.sort(
            key=lambda r: (
                r.day,
                TYPES.get(r.type.lower()) != "routine",
                r.type,
                _tidy(r.cells["comments"]),
            )
        )
        same_day: Counter = Counter()
        inspections = []
        for r in visits:
            same_day[r.day] += 1
            iid = f"{key}|{r.day}" + (f"|{same_day[r.day]}" if same_day[r.day] > 1 else "")
            inspections.append(_inspection(iid, r, known, quality))
            raw_records.append((iid, r.cells))
        last, truck = visits[-1], _is_truck(visits)
        place = last.place
        staged.append(
            StagedEstablishment(
                source_business_id=key,
                name=place.name,
                # A truck's address is often somebody's home
                address_line1=None if truck else place.address_line1,
                locality=place.locality,
                region="WA",
                postal_code=None if truck else place.postal_code,
                country_code="US",
                establishment_type="food_truck" if truck else "restaurant",
                native_type=None,  # the report doesn't say
                risk_level="unknown",
                native_risk_category=None,
                native_attributes={},
                inspections=tuple(inspections),
            )
        )
    return Pull(staged, raw_records, quality)
