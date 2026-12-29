"""Kitsap County places -> staged records. See SCHEMA.md for the source shape.

The county publishes a score out of 100 and the violations in its own short wording, without
item numbers or points. Each wording stands for one item on the state form, and four points on
the form take one off the score. So the points come from the form, and they only count when
they add up to the published score.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from itertools import product

from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.kitsap import CODE_SET
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

POINTS_PER_SCORE = 4  # points on the state form for each one off the score
INSPECTIONS = {
    "ROUTINE INSPECTION.": "routine",
    "FOLLOWUP INSPECTION.": "follow_up",
    "PROBATION INSPECTION.": "follow_up",
    "COMPLAINT INSPECTION.": "complaint",
    "PRE-OP INSPECTION.": "pre_opening",
    "PLAN REVIEW INSPECTION.": "other",
    "ADMIN HEARING INSPECTION.": "other",
    "OTHER INSPECTION.": "other",
}
ATTEMPTED = "Inspection attempted."  # nobody was inspected
CLOSED = "ESTABLISHMENT CLOSURE: closed during inspection."
NO_VIOLATIONS = "No violations present at time of inspection."
SEVERITY = {"red": "critical", "blue": "non_critical"}
TYPES = {
    "RESTAURANT": "restaurant",
    "RESTAURANT WITH LOUNGE": "restaurant",
    "LIMITED MENU": "restaurant",
    "GROCERY": "grocery",
    "SUPERMARKET": "grocery",
    "BAKERY (HIGH-RISK)": "bakery",
    "BAKERY (LOW-RISK)": "bakery",
    "MEAT MARKET": "market",
    "CATERER WITH COMMISSARY": "caterer",
    "CATERER WITH RESTAURANT": "caterer",
    "CATERER (LOW-RISK)": "caterer",
    "MOBILE UNIT": "food_truck",
    "MOBILE WITH RESTAURANT": "food_truck",
    "MOBILE (LOW-RISK)": "food_truck",
    "SCHOOL/CENTRAL KITCHEN": "school_lunch",
    "SCHOOL/WARMING KITCHEN": "school_lunch",
    "SCHOOL/HEADSTART": "school_lunch",
    "SOUP/FOOD BANK": "institution",
    "B&B/HOTEL/MOTEL": "lodging",
    "SPECIAL PROCESS": "other",
    "WAREWASHING": "other",
    "DEMONSTRATOR": "other",
}
# The county's own map leaves out the address of these.
NO_ADDRESS = {"MOBILE UNIT", "CATERER WITH COMMISSARY"}
OFFICE = "345 6TH ST"  # the health district's own address, on permits with no fixed place
NO_CITY = {"UNK.", "CATERER"}
TEST_PLACE = "DON'T DELETE THIS TEST"  # a row the county uses to try things out

# The county's wording -> the item on the state form, and its points when an item has two.
WORDING: dict[str, tuple[str, int | None]] = {
    "PIC certified, code compliant, correct answers.": ("01", None),
    "Unavailable or Expired food cards.": ("02", None),
    "Bare hand contact with RTE foods.": ("05", None),
    "Inadequate handwashing facilities.": ("06", None),
    "Fruits or vegetables improperly washed.": ("09", None),
    "Foods unwholesome or spoiled.": ("10", None),
    "Foods not properly disposed when required.": ("11", None),
    "Improper shellfish ID, fish parasite destruction.": ("12", None),
    "Raw meat contact surfaces not sanitized.": ("13", None),
    "Raw meats stored above RTE foods.": ("14", None),
    "Improper cooling procedures.": ("16", None),
    "Improper hot holding temperature (less than 130F).": ("17", 25),
    "Improper hot holding temperature (130F to 139F).": ("17", 5),
    "Improper use of time as a control.": ("19", None),
    "Improper cold holding temperatures.": ("21", None),
    "Thermometers not used to check PHF temperature.": ("22", None),
    "Non-compliant with risk control plans.": ("26", None),
    "No variance for specialized processing methods.": ("27", None),
    "Improper thawing methods.": ("30", None),
    "Food properly labeled.": ("31", None),
    "Presence of pests not effectively controlled.": ("32", None),
    "Foods not protected from potential contamination.": ("33", None),
    "Single service items improperly stored or reused.": ("39", None),
    "Nonfood contact surfaces unclean.": ("43", None),
}


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    points_unexplained: int = 0
    attempted: int = 0

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(60)) for k, c in self.unknown.items()},
            "points_unexplained": self.points_unexplained,
            "attempted": self.attempted,
        }


@dataclass(frozen=True)
class Found:
    text: str
    severity: str
    item: str | None
    options: tuple[Decimal, ...]  # the points it can carry


def _clean(s: str | None) -> str | None:
    return re.sub(r"\s+", " ", s).strip() or None if s else None


def _is_test(place: dict) -> bool:
    return (place["EstName"] or "").startswith(TEST_PLACE)


def _head(row: dict) -> tuple[str, list[tuple[str | None, str]]]:
    """The type of inspection, and what's left of the description after it."""
    parts = [(color, text) for color, text in row["description"]]
    if not parts:
        return "", []
    kind = re.match(r".*?INSPECTION\.|.*", parts[0][1])[0]
    rest = parts[0][1].removeprefix(kind).strip()
    return kind, ([(parts[0][0], rest)] if rest else []) + parts[1:]


def _day(row: dict) -> date:
    return datetime.strptime(row["date"], "%m/%d/%Y").date()


def _keyed(record: dict) -> list[tuple[str, dict]]:
    """The inspections of a place with a key for each. The county shows no ID, so it's the
    place, the day and the type, plus a number when that happens twice."""
    pid, seen, out = record["place"]["EstID"].strip(), Counter(), []
    for row in record["inspections"]:
        kind = _head(row)[0].removesuffix(".").removesuffix(" INSPECTION").lower()
        key = f"{pid}|{_day(row)}|{kind}"
        seen[key] += 1
        out.append((f"{key}|{seen[key]}" if seen[key] > 1 else key, row))
    return out


def raw_records(places: list[dict]) -> list[tuple[str, dict]]:
    """One record per place and one per inspection, so a new inspection leaves the older ones
    alone."""
    out = []
    for record in places:
        out.append((f"place:{record['place']['EstID'].strip()}", record["place"]))
        out += [(f"inspection:{key}", row) for key, row in _keyed(record)]
    return out


def _violations(
    parts: list[tuple[str | None, str]], closed: bool, known: dict[str, Item], quality: Quality
) -> list[Found]:
    out = []
    for color, text in parts:
        for s in re.split(r"(?<=\.) (?=[A-Z])", text):
            if s in (CLOSED, NO_VIOLATIONS):
                continue
            code, fixed = WORDING.get(s, (None, None))
            item = known[code] if code else None
            if item is None:
                quality.unknown["wording"][s] += 1
            severity = SEVERITY.get(color or "", "unknown")
            if closed:  # a closure is all red, minor violations too
                severity = item.severity if item else "unknown"
            elif item and item.severity != severity:
                quality.unknown["color"][f"{color}: {s}"] += 1
            options = (Decimal(fixed),) if fixed else item.points if item else ()
            out.append(Found(s, severity, code, options))
    return out


def _points(found: list[Found], score: Decimal | None) -> list[Decimal] | None:
    """The points of each violation, if the state form explains the published score."""
    if score is None or any(f.item is None or f.severity == "unknown" for f in found):
        return None
    total = (100 - score) * POINTS_PER_SCORE
    return next((list(p) for p in product(*(f.options for f in found)) if sum(p) == total), None)


def _inspection(
    key: str, row: dict, known: dict[str, Item], quality: Quality
) -> StagedInspection | None:
    native, parts = _head(row)
    if native == ATTEMPTED:
        quality.attempted += 1
        return None
    kind = INSPECTIONS.get(native)
    if kind is None:
        quality.unknown["inspection_type"][native] += 1
    text = " ".join(t for _, t in parts)
    # Any other wording about a closure is a question for a person, not a "no".
    closed = True if CLOSED in text else None if "CLOSURE" in text.upper() else False

    score = None
    if re.fullmatch(r"\d+(\.\d+)?", row["score"]):
        score = Decimal(row["score"])
    elif row["score"] not in ("", "N/A"):
        quality.unknown["score"][row["score"]] += 1

    found = _violations(parts, closed is True, known, quality)
    points = _points(found, score)
    if points is None and score is not None:
        quality.points_unexplained += 1

    def total(severity: str) -> Decimal | None:
        if points is None:
            return None
        return sum(
            (p for f, p in zip(found, points, strict=True) if f.severity == severity), Decimal(0)
        )

    rid = f"inspection:{key}"
    return StagedInspection(
        source_inspection_id=key,
        inspection_date=_day(row),
        inspection_type=kind or "other",
        native_inspection_type=native.removesuffix("."),
        score=score,
        score_direction="higher_better",
        red_points=total("critical"),
        blue_points=total("non_critical"),
        native_result=CLOSED if closed else None,
        result_normalized="closed" if closed else "unknown",
        closed_business=closed,
        record_ids=(rid,),
        violations=tuple(
            StagedViolation(
                source_violation_id=f"{rid}:{n}",
                severity=f.severity,
                points=p,
                native_code=f.item,
                original_text=f.text,
                record_id=rid,
            )
            for n, (f, p) in enumerate(
                zip(found, points or [None] * len(found), strict=True), start=1
            )
        ),
    )


def parse(places: list[dict], today: date) -> tuple[list[StagedEstablishment], Quality]:
    known = items(CODE_SET)
    quality = Quality()
    out = []
    for record in places:
        place = record["place"]
        if _is_test(place):
            continue
        native = _clean(place["Type"]) or ""
        kind = TYPES.get(native)
        if kind is None:
            quality.unknown["type"][native] += 1
        street, city = _clean(place["Street"]), _clean(place["City"])
        zip_code = re.match(r"\d{5}", place["Zipcode"] or "")
        nowhere = street == OFFICE
        if nowhere or native in NO_ADDRESS:
            street = None
        staged = [_inspection(k, row, known, quality) for k, row in _keyed(record)]
        future = [i for i in staged if i and i.inspection_date > today]
        if future:
            quality.unknown["date"].update(str(i.inspection_date) for i in future)
        out.append(
            StagedEstablishment(
                source_business_id=place["EstID"].strip(),
                name=_clean(place["EstName"]) or "",
                address_line1=street,
                locality=None if nowhere or city in NO_CITY else city,
                region="WA",
                postal_code=zip_code[0] if zip_code and not nowhere else None,
                country_code="US",
                establishment_type=kind or "other",
                native_type=native,
                risk_level="unknown",  # the county doesn't publish one
                native_risk_category=None,
                native_attributes={},
                published_rating=_clean(place["SafetyCategory"]) or "",
                inspections=tuple(
                    sorted(
                        (i for i in staged if i and i.inspection_date <= today),
                        key=lambda i: (i.inspection_date, i.source_inspection_id),
                    )
                ),
            )
        )
    return sorted(out, key=lambda e: e.source_business_id), quality
