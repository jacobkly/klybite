"""The page's places -> staged records. See SCHEMA.md for the source shape."""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.polite import PoliteClient
from klybite.ingest.small import Pull, SmallSource, SourceShapeChanged
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation
from klybite.ingest.whitman import CODE_SET, PAGE_URL, SOURCE_SLUG, page

MIN_PLACES = 100  # there were 190 in December 2026
TYPES = {
    "routine inspection": "routine",
    "first re-inspection": "follow_up",
    "second re-inspection": "follow_up",
    "follow-up inspection": "follow_up",
    "pre-operational": "pre_opening",
    "complaint": "complaint",
    # How often a place is due. It doesn't say what the visit was for, so it isn't a routine one
    "every 12 months": "other",
    "every 12-18 months": "other",
    "every 6-12 months": "other",
}
KINDS = {
    "": "restaurant",
    "Food Establishment": "restaurant",
    "Mobile Unit": "food_truck",
    "Approved Kitchen": "other",
}
# The county writes results as a sentence in its notes. Only these sentences are ever shown,
# since the rest of a note can be about a person. (result, closed)
RESULTS = [
    (re.compile(r"Permit suspended for imminent health hazard"), "closed", True),
    (re.compile(r"Closed until required equipment repairs are made"), "closed", True),
    (re.compile(r"This is a fail(?:ed)? inspection"), "fail", None),
    (re.compile(r"This is a passed inspection"), "pass", None),
    (re.compile(r"Compliance met"), "pass", None),
    (re.compile(r"Approved to (?:re-?)?open"), "pass", None),
    (re.compile(r"[Pp]laced on a (?:\d+ week )?compliance schedule"), "conditional", None),
    (re.compile(r"Placed on (?:\d+ week )?compliance schedule"), "conditional", None),
    (re.compile(r"A re-inspection will occur within \d+ days"), "conditional", None),
]
_VIOLATION = re.compile(r"(\d{1,2}) — (?:(\d{1,3}) points? — )?(\S.*)")
_WHERE = re.compile(r"(?:(?P<street>.+), )?(?P<city>[^,]+), WA(?: (?P<zip>\d{5}))?(?:-\d{4})?")


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    rows: int = 0
    skipped: Counter = field(default_factory=Counter)
    totals_disagree: int = 0
    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))

    def as_dict(self) -> dict:
        return {
            "rows_skipped": dict(self.skipped),
            "totals_disagree": self.totals_disagree,
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
        }


def _day(text: str) -> date | None:
    try:
        return datetime.strptime(text, "%m/%d/%Y").date()
    except ValueError:
        return None


def _number(text: str) -> Decimal | None:
    return Decimal(text) if re.fullmatch(r"\d{1,3}", text) else None


def _scores(row: dict) -> tuple[Decimal | None, Decimal | None, Decimal | None]:
    """(total, red, blue). A blank red or blue is 0 when the other one is the whole total."""
    total, red, blue = (_number(row[k]) for k in ("total", "red", "blue"))
    if total is not None:
        red = Decimal(0) if red is None and row["red"] == "" and total == (blue or 0) else red
        blue = Decimal(0) if blue is None and row["blue"] == "" and total == red else blue
    return total, red, blue


def _result(notes: str) -> tuple[str | None, str, bool | None]:
    for sentence, normalized, closed in RESULTS:
        if m := sentence.search(notes):
            return m[0], normalized, closed
    return None, "unknown", None


def _violations(iid: str, row: dict, known: dict[str, Item], quality: Quality):
    seen: Counter = Counter()
    for color, text in row["violations"]:
        m = _VIOLATION.fullmatch(text)
        code = m[1].zfill(2) if m else None
        if code not in known:
            quality.unknown["violation"][text[:60]] += 1
        key = code or "other"
        seen[key] += 1
        item = known.get(code or "")
        by_color = {"red": "critical", "blue": "non_critical"}.get(color, "unknown")
        yield StagedViolation(
            source_violation_id=key if seen[key] == 1 else f"{key}-{seen[key]}",
            severity=item.severity if item else by_color,
            points=_number(m[2] or "") if m else None,
            native_code=code,
            original_text=m[3] if m else text,
            record_id=iid,
        )


def _inspection(
    iid: str, day: date, row: dict, known: dict[str, Item], quality: Quality
) -> StagedInspection:
    total, red, blue = _scores(row)
    marked = tuple(_violations(iid, row, known, quality))
    if total != sum((v.points or 0 for v in marked), Decimal(0)):
        quality.totals_disagree += 1  # the page's own scores win
    kind = TYPES.get(row["type"].lower())
    if kind is None:
        quality.unknown["inspection_type"][row["type"]] += 1
    native, normalized, closed = _result(row["notes"])
    return StagedInspection(
        source_inspection_id=iid,
        inspection_date=day,
        inspection_type=kind or "other",
        native_inspection_type=row["type"] or None,
        score=total,
        score_direction="lower_better",
        red_points=red,
        blue_points=blue,
        native_result=native,
        result_normalized=normalized,
        closed_business=closed,
        record_ids=(iid,),
        violations=marked,
    )


def _visits(place: dict, as_of: date, quality: Quality) -> list[tuple[str, date, dict]]:
    """(id, day, row), oldest first. The page has no inspection ID, so it's the place and the
    day. A routine inspection goes first, so a second one that day can't take over its ID."""
    rows = []
    for row in place["rows"]:
        quality.rows += 1
        day = _day(row["date"])
        if day is None or day > as_of:
            quality.skipped["no usable date"] += 1
        elif (day, row) in rows:
            quality.skipped["repeated"] += 1
        else:
            rows.append((day, row))
    rows.sort(
        key=lambda r: (r[0], TYPES.get(r[1]["type"].lower()) != "routine", sorted(r[1].items()))
    )
    same_day: Counter = Counter()
    out = []
    for day, row in rows:
        same_day[day] += 1
        n = same_day[day]
        out.append((f"{place['id']}|{day}" + (f"|{n}" if n > 1 else ""), day, row))
    return out


def parse(html: str, as_of: date) -> Pull:
    known = items(CODE_SET)
    quality = Quality()
    found = page.places(html)
    if len(found) < MIN_PLACES:
        raise SourceShapeChanged(f"only {len(found)} places on the page")
    if twice := [k for k, n in Counter(p["id"] for p in found).items() if n > 1]:
        raise SourceShapeChanged(f"places share an ID: {twice[:5]}")

    staged, raw_records = [], []
    for p in sorted(found, key=lambda p: p["id"]):
        visits = _visits(p, as_of, quality)
        where = _WHERE.fullmatch(p["where"])
        if not where:
            quality.unknown["where"][p["where"]] += 1
        kind = KINDS.get(p["kind"])
        if kind is None:
            quality.unknown["kind"][p["kind"]] += 1
        # A truck's address is often somebody's home
        address = where if where and kind != "food_truck" else None
        head = {k: p[k] for k in ("id", "name", "where", "kind")}
        raw_records += [(iid, {"place": head, **row}) for iid, _, row in visits]
        staged.append(
            StagedEstablishment(
                source_business_id=p["id"],
                name=p["name"],
                address_line1=address["street"] if address else None,
                locality=where["city"] if where else None,
                region="WA",
                postal_code=address["zip"] if address else None,
                country_code="US",
                establishment_type=kind or "restaurant",
                native_type=p["kind"] or None,
                risk_level="unknown",
                native_risk_category=None,
                native_attributes={},
                inspections=tuple(
                    _inspection(iid, day, row, known, quality) for iid, day, row in visits
                ),
            )
        )
    if quality.skipped["no usable date"] > 0.05 * quality.rows:
        raise SourceShapeChanged(f"{quality.skipped['no usable date']} rows have no usable date")
    return Pull(staged, raw_records, quality.as_dict())


def fetch(client: PoliteClient) -> str:
    return client.get_text(PAGE_URL)


SOURCE = SmallSource(SOURCE_SLUG, fetch, parse)
