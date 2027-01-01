"""Paragon places -> staged records. See SCHEMA.md for the source shape.

The department publishes two scores for each inspection: one for risk factors and one for good
retail practices. Each counts the violations, and a repeat counts twice. We keep both as they
are, and never work out our own from the violations.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from klybite.ingest.paragon import Portal
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

INSPECTIONS = {
    "Routine": "routine",
    "Regular Inspection": "routine",
    "Ad Hoc Routine": "routine",
    "Follow-Up": "follow_up",
    "Complaint": "complaint",
    "Pre-Operational": "pre_opening",
    "Pre-Opening/Investigation": "pre_opening",
    "VCR": "other",  # a correction report the place sends in, nobody visited
    "Modified HACCP": "other",
    "Enforcement": "other",
    "Quarterly": "other",  # extra visits to food processors
    "Papered": "other",
    "Final": "other",
    "Other": "other",
}
# How a place type starts -> ours. "School - Elementary School" and every other school are one.
# The two departments have lists of their own.
TYPES = {
    # Pocatello
    "Food Service Restaurant": "restaurant",
    "Food Service - Institutional": "institution",
    "Food Service - Caterer": "caterer",
    "Tavern": "restaurant",
    "Deli": "restaurant",
    "Bakery": "bakery",
    "Retail Food": "grocery",
    "Meat Market": "market",
    "School": "school_lunch",
    "Commissary": "commissary",
    "Mobile Food": "food_truck",
    "Food Processing": "other",
    "Additional Facility": "other",
    "Temporary Food": "other",
    # Idaho Falls
    "Restaurant": "restaurant",
    "Kiosk": "restaurant",
    "Convenience": "grocery",
    "Produce": "market",
    "Meat - ": "market",
    "Institutional": "institution",
    "Candy": "market",
    "Water": "other",
    "Processor": "other",
}
STATE_ZIPS = range(832, 839)  # the first three digits of every ZIP code in Idaho
_ADDRESS = re.compile(r"(?:(.*), )?(.*?) ?\b(\d{5})(?:-\d{4})?")


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    without_type: int = 0  # places with no report to read their type from

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(60)) for k, c in self.unknown.items()},
            "places_without_type": self.without_type,
        }


def raw_records(places: dict[str, dict]) -> list[tuple[str, dict]]:
    """One record per place and one per inspection, so a new inspection leaves the older ones
    alone."""
    out = []
    for pid, record in places.items():
        out.append((f"place:{pid}", record["place"]))
        out += [
            (f"inspection:{row['id']}", row | {"report": record["reports"].get(row["id"])})
            for row in record["inspections"]
        ]
    return out


def _score(text: str, quality: Quality) -> Decimal | None:
    if re.fullmatch(r"\d+(\.\d+)?", text):
        return Decimal(text)
    if text:
        quality.unknown["score"][text] += 1
    return None


def _code(text: str) -> str | None:
    """The section of the food code, without the paragraph: 3-501.16(A)(2) is 3-501.16."""
    m = re.search(r"\d-\d{3}\.\d+", text)
    return m[0] if m else text or None


def _inspection(row: dict, report: dict | None, quality: Quality) -> StagedInspection:
    kind = INSPECTIONS.get(row["type"])
    if kind is None:
        quality.unknown["inspection_type"][row["type"]] += 1
    risk, good = (_score(row[k], quality) for k in ("score_rf", "score_grp"))
    rid = f"inspection:{row['id']}"
    return StagedInspection(
        source_inspection_id=row["id"],
        inspection_date=date.fromisoformat(row["date"]),
        inspection_type=kind or "other",
        native_inspection_type=row["type"],
        score=risk,
        score_direction="lower_better",
        red_points=risk,
        blue_points=good,
        native_result=None,
        result_normalized="unknown",  # they don't publish a pass or a fail
        closed_business=None,
        record_ids=(rid,),
        violations=tuple(
            StagedViolation(
                source_violation_id=f"{rid}:{n}",
                severity="critical" if v["risk"] else "non_critical",
                points=None,
                native_code=_code(v["code"]),
                original_text=v["text"],
                record_id=rid,
            )
            for n, v in enumerate((report or {}).get("violations", ()), start=1)
        ),
    )


def parse(
    places: dict[str, dict], portal: Portal, today: date
) -> tuple[list[StagedEstablishment], Quality]:
    quality = Quality()
    out = []
    for pid, record in sorted(places.items()):
        place, reports = record["place"], record["reports"]
        # The list doesn't say what kind of place it is, only the reports do. Newest first.
        native = next(
            (
                t
                for row in record["inspections"]
                if (t := reports.get(row["id"], {}).get("place_type"))
            ),
            None,
        )
        kind = next((t for start, t in TYPES.items() if (native or "").startswith(start)), None)
        if native is None:
            quality.without_type += 1
        elif kind is None:
            quality.unknown["type"][native] += 1

        found = _ADDRESS.fullmatch(place["address"])
        street, city, zip_code = found.groups() if found else (None, None, None)
        if place["address"] and not found:
            quality.unknown["address"][place["address"]] += 1
        staged = [_inspection(r, reports.get(r["id"]), quality) for r in record["inspections"]]
        for i in staged:
            if i.inspection_date > today:
                quality.unknown["date"][str(i.inspection_date)] += 1
        out.append(
            StagedEstablishment(
                source_business_id=pid,
                name=place["name"],
                address_line1=None if kind == "food_truck" else street or None,
                locality=city or None,
                # The address has no state, and a few owners are elsewhere
                region=portal.state if zip_code and int(zip_code[:3]) in STATE_ZIPS else None,
                postal_code=zip_code,
                country_code="US",
                establishment_type=kind or "other",
                native_type=native,
                risk_level="unknown",
                native_risk_category=None,
                inspections=tuple(
                    sorted(
                        (i for i in staged if i.inspection_date <= today),
                        key=lambda i: (i.inspection_date, i.source_inspection_id),
                    )
                ),
            )
        )
    return out, quality
