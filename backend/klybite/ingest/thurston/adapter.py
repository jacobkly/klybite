"""The look-up page -> staged records. See SCHEMA.md for the source shape.

A record that can't be read is skipped or left empty, never guessed at. The notes column
stays in the raw copy. It must not reach a staged record, a log line or an error.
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
from klybite.ingest.thurston import CODE_SET
from klybite.ingest.thurston.matches import Matches
from klybite.ingest.thurston.page import COLUMNS, PageChanged, Table, tables
from klybite.ingest.thurston.place import Place, read

MIN_INSPECTIONS = 40  # the smallest page we've seen had 91
MAX_UNREADABLE = 0.05
MAX_AGE = timedelta(days=21)  # the newest inspection on a page that's kept up
OLDEST = timedelta(days=365)  # the page holds a month or so, so an older date is a typo

# How a permit type starts
TYPES = (
    ("food service", "restaurant"),
    ("food establishment", "restaurant"),
    ("new fe", "restaurant"),
    ("coffee shop", "restaurant"),
    ("deli", "restaurant"),
    ("bakery", "bakery"),
    ("mobile food", "food_truck"),
    ("catering", "caterer"),
    ("grocery", "grocery"),
    ("concession", "other"),
    ("meat", "market"),
    ("seafood", "market"),
    ("produce", "grocery"),
)
COUNTER_TYPES = {
    "bakery": "bakery", "meat": "market", "seafood": "market", "grocery": "grocery",
    "produce": "grocery", "produce cutting": "grocery", "catering": "caterer",
}  # fmt: skip
# A permit type that names the counter inside a store, like "Deli" or
# "Food Service Establishment (Orient Express)"
_COUNTER = re.compile(
    r"(bakery|deli|meat|seafood|produce)|food service establishment\s*\((.+)\)", re.I
)
_DATE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})")
_ITEM = re.compile(r"#\s*(\d{1,2})(?!\d)")


@dataclass
class Quality:
    """What didn't fit. `unreadable` rows count toward stopping the pull."""

    rows: int = 0
    unreadable: int = 0
    skipped: Counter = field(default_factory=Counter)  # reason -> rows left out
    undated: list[str] = field(default_factory=list)  # headings, to look up by hand
    points_blank: int = 0
    items_unexplained: int = 0
    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))

    def as_dict(self) -> dict:
        return {
            "rows_unreadable": self.unreadable,
            "rows_skipped": dict(self.skipped),
            "undated": self.undated[:20],
            "points_blank": self.points_blank,
            "points_unexplained": self.items_unexplained,
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
        }


@dataclass(frozen=True)
class Pull:
    staged: list[StagedEstablishment]
    raw_records: list[tuple[str, dict]]  # with the notes, so private
    quality: Quality

    @property
    def keys(self) -> set[str]:
        return {e.source_business_id for e in self.staged}


def _day(text: str, as_of: date) -> date | None:
    m = _DATE.fullmatch(text)
    if m is None:
        return None
    month, day, year = (int(g) for g in m.groups())
    try:
        d = date(year + 2000 if year < 100 else year, month, day)
    except ValueError:
        return None
    return d if as_of - OLDEST <= d <= as_of else None


def _number(text: str) -> Decimal | None:
    return Decimal(text) if re.fullmatch(r"\d{1,3}", text) else None


def _split(text: str) -> list[tuple[str, str]]:
    """(two digit item, its text) for each "#21 ..." in the deficiencies."""
    found = list(_ITEM.finditer(text))
    ends = [m.start() for m in found[1:]] + [len(text)] * bool(found)
    return [
        (m[1].zfill(2), text[m.end() : end].strip().lstrip("-–:. "))
        for m, end in zip(found, ends, strict=True)
    ]


def _points(
    found: list[Item | None], red: Decimal | None, blue: Decimal | None
) -> list[Decimal] | None:
    """The points for each item, only when the state form explains both published numbers."""
    if red is None or blue is None or None in found:
        return None
    for points in product(*(i.points for i in found)):
        by_color = {"critical": Decimal(0), "non_critical": Decimal(0)}
        for item, p in zip(found, points, strict=True):
            by_color[item.severity] += p
        if by_color == {"critical": red, "non_critical": blue}:
            return list(points)
    return None


def _inspection(
    iid: str, day: date, row: dict[str, str], known: dict[str, Item], quality: Quality
) -> StagedInspection:
    red, blue, total = (_number(row[c]) for c in COLUMNS[2:5])
    if None in (red, blue, total) or red + blue != total:
        quality.points_blank += 1
        red = blue = total = None

    split = _split(row["Deficiencies"])
    for code, _ in split:
        if code not in known:
            quality.unknown["item"][code] += 1
    found = [known.get(code) for code, _ in split]
    points = _points(found, red, blue)
    if points is None and total is not None:
        quality.items_unexplained += 1

    seen: Counter = Counter()
    violations = []
    for (code, text), item, p in zip(split, found, points or [None] * len(split), strict=True):
        seen[code] += 1
        violations.append(
            StagedViolation(
                source_violation_id=code if seen[code] == 1 else f"{code}-{seen[code]}",
                severity=item.severity if item else "unknown",
                points=p,
                native_code=code,
                original_text=text,
                record_id=iid,
            )
        )
    return StagedInspection(
        source_inspection_id=iid,
        inspection_date=day,
        inspection_type="routine",  # ours. The page has no type, see the methodology
        native_inspection_type=None,
        score=total,
        score_direction="lower_better",
        red_points=red,
        blue_points=blue,
        native_result=None,
        result_normalized="unknown",
        closed_business=None,  # the page doesn't publish closures
        record_ids=(iid,),
        violations=tuple(violations),
    )


def _type(permit: str, counter: str | None, quality: Quality) -> str:
    if kind := COUNTER_TYPES.get((counter or "").lower()):
        return kind
    kind = next((t for start, t in TYPES if permit.lower().startswith(start)), None)
    if kind is None:
        quality.unknown["permit_type"][permit] += 1
    return kind or "other"


def inspection_tables(html: str) -> list[Table]:
    """The tables with inspections in them. Raises if their columns aren't the ones we know."""
    out = []
    for t in tables(html):
        header = t.rows[0] if t.rows else []
        if tuple(header) == COLUMNS:
            out.append(t)
        elif len(set(header) & set(COLUMNS)) >= 3:
            raise PageChanged(f"a table has the columns {header}")
    if not out:
        raise PageChanged("no inspection tables on the page")
    return out


@dataclass(frozen=True)
class _Row:
    place: Place
    key: str
    heading: str
    day: date
    cells: dict[str, str]

    @property
    def id(self) -> str:
        return f"{self.key}|{self.day}"


def _rows(html: str, as_of: date, matches: Matches, quality: Quality) -> list[_Row]:
    out: dict[str, _Row] = {}
    conflicts = set()
    for t in inspection_tables(html):
        heading = t.heading[-1] if t.heading else ""
        for cells in t.rows[1:]:
            quality.rows += 1
            row = dict(zip(COLUMNS, cells, strict=False))
            counter = _COUNTER.fullmatch(row.get("Permit Type", ""))
            place = read(heading, counter and (counter[1] or counter[2]).strip())
            day = _day(row.get("Inspection Date", ""), as_of)
            reason = (
                "wrong number of cells" if len(cells) != len(COLUMNS)
                else "no name" if place is None
                else "no usable date" if day is None
                else None
            )  # fmt: skip
            if reason:
                quality.skipped[reason] += 1
                quality.unreadable += 1
                if reason == "no usable date":
                    quality.undated.append(heading)
                continue
            if any(_number(row[c]) is None for c in COLUMNS[2:5]):
                quality.unreadable += 1  # kept, with no points
            r = _Row(place, matches.key(place.key), heading, day, row)
            first = out.setdefault(r.id, r)
            if first is not r:
                same = first.cells == r.cells
                quality.skipped["repeated" if same else "two different ones on one day"] += 1
                if not same:
                    conflicts.add(r.id)
    # Two records that disagree about one place and day. Nothing says which is right.
    quality.skipped["two different ones on one day"] += len(conflicts)
    quality.skipped = +quality.skipped
    return [r for iid, r in out.items() if iid not in conflicts]


def _check(rows: list[_Row], quality: Quality, as_of: date) -> None:
    if quality.unreadable > MAX_UNREADABLE * quality.rows:
        raise PageChanged(f"{quality.unreadable} of {quality.rows} inspections can't be read")
    if len(rows) < MIN_INSPECTIONS:
        raise PageChanged(f"only {len(rows)} inspections on the page")
    newest = max(r.day for r in rows)
    if as_of - newest > MAX_AGE:
        raise PageChanged(f"the newest inspection is from {newest}")


def parse(html: str, as_of: date, matches: Matches) -> Pull:
    """Raises PageChanged when the page can't be trusted, so nothing of it is stored."""
    known = items(CODE_SET)
    quality = Quality()
    rows = _rows(html, as_of, matches, quality)
    _check(rows, quality, as_of)

    by_place: dict[str, list[_Row]] = defaultdict(list)
    for r in sorted(rows, key=lambda r: r.id):
        by_place[r.key].append(r)
    staged = []
    for key, visits in sorted(by_place.items()):
        last = visits[-1]
        place, permit = last.place, last.cells["Permit Type"]
        attrs = {"heading": last.heading}
        if place.counter:
            attrs["program_identifier"] = place.counter
        staged.append(
            StagedEstablishment(
                source_business_id=key,
                name=place.name,
                address_line1=place.address_line1,
                locality=place.locality,
                region="WA",
                postal_code=place.postal_code,
                country_code="US",
                establishment_type=_type(permit, place.counter, quality),
                native_type=permit or None,
                risk_level="unknown",
                native_risk_category=None,
                native_attributes=attrs,
                inspections=tuple(
                    _inspection(r.id, r.day, r.cells, known, quality) for r in visits
                ),
            )
        )
    return Pull(staged, [(r.id, {"heading": r.heading, "row": r.cells}) for r in rows], quality)
