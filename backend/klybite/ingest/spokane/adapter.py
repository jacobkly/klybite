"""The report's places -> staged records. See SCHEMA.md for the source shape."""

from __future__ import annotations

import base64
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal

from klybite.ingest import pdf, places
from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.polite import PoliteClient
from klybite.ingest.small import Pull, SmallSource, SourceShapeChanged
from klybite.ingest.spokane import CODE_SET, REPORT_URL, SOURCE_SLUG
from klybite.ingest.spokane.report import Heading, Visit, read
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

MIN_PLACES = 1000  # there were 1,997 in January 2026
MAX_PAGES = 600  # it had 253
MAX_UNKNOWN = 0.01  # the share of lines that may fit nothing
TYPES = {
    "routine inspection": "routine",
    "1st re-inspection": "follow_up",
    "2nd re-inspection": "follow_up",
    "3rd re-inspection": "follow_up",
    "follow-up inspection": "follow_up",
    "pre operational": "pre_opening",
    "educational visit": "consultation",
    "site visit": "other",
}
# The report doesn't say what kind of place it is, so only a name that says so counts
_TRUCK = re.compile(r"\bfood (?:truck|trailer)|\bice cream truck", re.I)


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    period: str
    skipped: Counter = field(default_factory=Counter)
    unclear_points: int = 0
    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))

    def as_dict(self) -> dict:
        return {
            "period": self.period,
            "rows_skipped": dict(self.skipped),
            "unclear_points": self.unclear_points,
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items() if c},
        }


def _day(text: str) -> date | None:
    try:
        return datetime.strptime(text, "%m/%d/%Y").date()
    except ValueError:
        return None


def red_points(codes: set[str], known: dict[str, Item]) -> tuple[Decimal, Decimal] | None:
    """The lowest and highest red points these items can add up to on the state form. None when
    an item isn't on the form, since a sum without it could be too low."""
    if not codes <= known.keys():
        return None
    red = [known[c].points for c in codes if known[c].severity == "critical"]
    return sum((p[-1] for p in red), Decimal(0)), sum((p[0] for p in red), Decimal(0))


def _violations(iid: str, visit: Visit, known: dict[str, Item], quality: Quality):
    seen: Counter = Counter()
    for code, text in visit.violations:
        item = known.get(code)
        if item is None:
            quality.unknown["violation"][f"{code} {text[:60]}"] += 1
        seen[code] += 1
        yield StagedViolation(
            source_violation_id=code if seen[code] == 1 else f"{code}-{seen[code]}",
            severity=item.severity if item else "unknown",
            points=item.points[0] if item and len(item.points) == 1 else None,
            native_code=code,
            original_text=text,
            record_id=iid,
        )


def _inspection(
    iid: str, day: date, visit: Visit, known: dict[str, Item], quality: Quality
) -> StagedInspection:
    kind = TYPES.get(visit.type.lower())
    if kind is None:
        quality.unknown["inspection_type"][visit.type] += 1
    low, high = red_points({code for code, _ in visit.violations}, known) or (None, None)
    quality.unclear_points += low != high
    return StagedInspection(
        source_inspection_id=iid,
        inspection_date=day,
        inspection_type=kind or "other",
        native_inspection_type=visit.type or None,
        score=None,
        score_direction=None,
        red_points=None,
        blue_points=None,
        native_result=None,
        result_normalized="unknown",
        closed_business=None,
        record_ids=(iid,),
        violations=tuple(_violations(iid, visit, known, quality)),
        red_points_low=low,
        red_points_high=high,
    )


def _visits(
    key: str, headings: list[Heading], as_of: date, quality: Quality
) -> list[tuple[str, date, Heading, Visit]]:
    """Oldest first, with an ID. The report has none, so it's the place and the day. A routine
    inspection goes first, so a second one that day can't take over its ID."""
    rows = []
    for heading in headings:
        for visit in heading.visits:
            day = _day(visit.date)
            if day is None or day > as_of:
                quality.skipped["no usable date"] += 1
            elif any((day, visit) == (d, v) for d, _, v in rows):
                quality.skipped["repeated"] += 1
            else:
                rows.append((day, heading, visit))
    rows.sort(
        key=lambda r: (
            r[0],
            TYPES.get(r[2].type.lower()) != "routine",
            r[2].type,
            sorted(r[2].violations),
            r[1].name,
            r[1].address,
        )
    )
    same_day: Counter = Counter()
    out = []
    for day, heading, visit in rows:
        same_day[day] += 1
        n = same_day[day]
        out.append((f"{key}|{day}" + (f"|{n}" if n > 1 else ""), day, heading, visit))
    return out


def parse(answer: str, as_of: date) -> Pull:
    try:
        report = read(lines := pdf.lines(base64.b64decode(answer), pages=MAX_PAGES))
    except pdf.Unreadable as e:
        raise SourceShapeChanged(f"the report can't be read: {e}") from e
    if report.unknown.total() > MAX_UNKNOWN * len(lines):
        raise SourceShapeChanged(f"lines we don't know: {report.unknown.most_common(5)}")

    # A place with two permits has two headings, and some are typed two ways
    by_key: dict[str, list[Heading]] = defaultdict(list)
    for h in report.places:
        by_key[places.key(h.name, h.address)].append(h)
    if len(by_key) < MIN_PLACES:
        raise SourceShapeChanged(f"only {len(by_key)} places in the report")

    known = items(CODE_SET)
    quality = Quality(report.period)
    quality.unknown["line"] = report.unknown
    staged, raw_records = [], []
    for key, headings in sorted(by_key.items()):
        visits = _visits(key, headings, as_of, quality)
        if not visits:
            continue
        # The name and address as typed for the newest inspection
        newest = max(visits, key=lambda v: (v[1], v[2].name, v[2].address))[2]
        truck = bool(_TRUCK.search(newest.name))
        raw_records += [
            (
                iid,
                {
                    "name": h.name,
                    "address": h.address,
                    "date": v.date,
                    "type": v.type,
                    "violations": [f"{code} {text}" for code, text in v.violations],
                },
            )
            for iid, _, h, v in visits
        ]
        staged.append(
            StagedEstablishment(
                source_business_id=key,
                name=newest.name,
                # A truck's address is often somebody's home
                address_line1=None if truck else newest.address,
                locality=None,
                region="WA",
                postal_code=None,
                country_code="US",
                establishment_type="food_truck" if truck else "restaurant",
                native_type=None,
                risk_level="unknown",
                native_risk_category=None,
                native_attributes={},
                inspections=tuple(
                    _inspection(iid, day, v, known, quality) for iid, day, _, v in visits
                ),
            )
        )
    rows = sum(len(h.visits) for h in report.places)
    if quality.skipped["no usable date"] > 0.05 * rows:
        raise SourceShapeChanged(f"{quality.skipped['no usable date']} rows have no usable date")
    return Pull(staged, raw_records, quality.as_dict())


def fetch(client: PoliteClient) -> str:
    return base64.b64encode(client.get_bytes(REPORT_URL)).decode()


# The report comes out once a year, so asking once a month is plenty. robots.txt asks for 3
# seconds between requests.
SOURCE = SmallSource(SOURCE_SLUG, fetch, parse, delay=3, every=timedelta(days=30))
