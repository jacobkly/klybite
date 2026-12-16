"""EnvisionConnect places -> staged records. See SCHEMA.md for the source shape.

One permit is one Klybite place, the same as King County. The source publishes a score
for each inspection but not the points for each violation, so the points come from the
state form and only count when they add up to the published score.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from functools import cache
from itertools import product

from klybite.ingest import violation_codes
from klybite.ingest.envision import Portal
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

FOOD = "FOOD"
SERVICES = {
    "ROUTINE INSPECTION": "routine",
    "ROUTINE INSPECTION - CHANGE OF OWNERSHIP": "routine",
    "REINSPECTION (NO FEE)": "follow_up",
    "REINSPECTION-FOOD (FEE CHARGED)": "follow_up",
}
# How a permit type starts, once any leading risk level is gone.
TYPES = {
    "SEATING ": "restaurant",
    "MOBILE FOOD VEHICLE": "food_truck",
    "CATERING": "caterer",
    "SCHOOL KITCHEN": "school_lunch",
    "SCHOOL SATELLITE KITCHEN": "school_lunch",
    "SCHOOLS CENTRAL KITCHEN": "school_lunch",
    "SCHOOL/YOUTH CONCESSION": "other",
    "DONATED FOOD DISTRIBUTING ORGANIZATION": "institution",
    "CAMP/PARK FOOD SERVICE": "other",
}
# What the permit covers inside a bigger store. Wins over a seating permit type.
COUNTERS = {
    "GROCERY": "grocery",
    "LIMITED GROCERY": "grocery",
    "MICROMARKET": "grocery",
    "MICRO MARKET": "grocery",
    "COMMISSARY": "commissary",
    "BAKERY": "bakery",
    "MEAT/FISH": "market",
    "SPEC FISH": "market",
}
_RISK = re.compile(r"\b(HIGH|MEDIUM|LOW)(?: RISK\b|$)")
_SEATING = re.compile(r"^SEATING (0-50|51-150|> 151)(?= )")
# The county puts a unit's label after its number, "711 112TH ST B1 STE".
_UNIT = re.compile(
    r"^(?P<street>\S+ .*?) (?:#\s?|-)?"
    r"(?P<id>[A-Z]{0,2}-?\d[A-Z0-9-]*(?: & \d+)?|[A-Z](?: ?[&-] ?[A-Z])?)"
    r" (?P<label>STE|UNIT|APT|RM|BLDG|#)$"
)
_LABEL = re.compile(r" (STE|UNIT|APT|RM|BLDG|#)$")
# The number after one of these, or after another number, belongs to the street.
_STREET_GOES_ON = re.compile(
    r"\b(HIGHWAY|ROUTE|SR|AVENUE)$|(?<!HIGHWAY)(?<!HWY)(?<!ROUTE)(?<!SR) \d+$"
)
_CITY = re.compile(r"^(?P<city>.*?)\s+(?P<state>[A-Z]{2})(?:\s+(?P<zip>\d{5})(?:-\d{4})?)?$")


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    points_unexplained: int = 0
    not_food: int = 0

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
            "points_unexplained": self.points_unexplained,
            "not_food": self.not_food,
        }


@dataclass(frozen=True)
class Item:
    severity: str
    points: tuple[Decimal, ...]  # highest first


@cache
def items(code_set: str) -> dict[str, Item]:
    """Two-digit item -> severity and the points it can carry. Items 17 and 21 have two
    codes on the state form, one for each size of temperature problem."""
    codes = next(s.codes for s in violation_codes.read().code_sets if s.code_set == code_set)
    by_item = defaultdict(list)
    for c in codes:
        by_item[c.code[:2]].append(c)
    return {
        k: Item(v[0].severity, tuple(sorted({Decimal(str(c.points)) for c in v}, reverse=True)))
        for k, v in by_item.items()
    }


def _clean(s: str | None) -> str | None:
    return re.sub(r"\s+", " ", s).strip() or None if s else None


def _address(line: str | None) -> str | None:
    """The address in its usual order, "711 112TH ST STE B1". A label with no number after
    it says nothing, so it goes. The raw record keeps the county's own line."""
    line = _clean(line)
    if not line:
        return line
    unit = _UNIT.match(line)
    if not unit or _STREET_GOES_ON.search(unit["street"]):
        return _LABEL.sub("", line)
    label = "#" if unit["label"] == "#" else f"{unit['label']} "
    return f"{unit['street']} {label}{unit['id']}"


def _points(found: list[tuple[dict, Item | None]], score: Decimal | None) -> list[Decimal] | None:
    """The points for each violation, if the state form explains the published score.

    Items 17 and 21 carry one of two values. `violation_degree` says which (1 is the
    higher), but inspectors sometimes leave it at 1, so it's only the first guess and the
    score decides.
    """
    if score is None or any(item is None for _, item in found):
        return None
    options = [
        item.points[::-1] if v.get("violation_degree") == "2" else item.points for v, item in found
    ]
    return next((list(p) for p in product(*options) if sum(p) == score), None)


def _inspection(i: dict, known: dict[str, Item], quality: Quality) -> StagedInspection:
    rid = f"inspection:{i['Oid']}"
    service = i["service"] or ""
    kind = SERVICES.get(_clean(service) or "")
    if kind is None:
        quality.unknown["service"][service] += 1
    score = None if i["score"] is None else Decimal(str(i["score"]))

    found = []
    for v in i["violations"] or []:
        item = known.get(v["violation_code"])
        if item is None:
            quality.unknown["violation_code"][str(v["violation_code"])] += 1
        found.append((v, item))
    points = _points(found, score)
    if points is None and score is not None:
        quality.points_unexplained += 1

    def total(severity: str) -> Decimal | None:
        if points is None:
            return None
        return sum(
            (p for (_, item), p in zip(found, points, strict=True) if item.severity == severity),
            Decimal(0),
        )

    return StagedInspection(
        source_inspection_id=i["Oid"],
        inspection_date=date.fromisoformat(i["activity_date"][:10]),
        inspection_type=kind or "other",
        native_inspection_type=service,
        score=score,
        score_direction="lower_better",
        red_points=total("critical"),
        blue_points=total("non_critical"),
        native_result=None,  # the site publishes a score and no pass or fail
        result_normalized="unknown",
        closed_business=None,  # the site doesn't publish closures
        record_ids=(rid,),
        violations=tuple(
            StagedViolation(
                source_violation_id=v["Oid"],
                severity=item.severity if item else "unknown",
                points=p,
                native_code=v["violation_code"],
                original_text=v["violation_description"] or "",
                record_id=rid,
            )
            for (v, item), p in zip(found, points or [None] * len(found), strict=True)
        ),
    )


def _permits(places: list[dict], quality: Quality | None = None):
    for place in places:
        for program in place["programs"]:
            if program["ProgramCategory"] == FOOD:
                yield place["facility"], program, place["inspections"][program["ProgramId"]]
            elif quality:
                quality.not_food += 1


def raw_records(places: list[dict]) -> list[tuple[str, dict]]:
    """One record per permit and one per inspection, so a new inspection leaves the
    older ones alone."""
    out = []
    for facility, program, inspections in _permits(places):
        pid = program["ProgramId"]
        out.append((f"place:{pid}", {"facility": facility, "program": program}))
        out += [
            (f"inspection:{i['Oid']}", {"ProgramId": pid, "inspection": i}) for i in inspections
        ]
    return out


def _type(permit: str, identifier: str | None) -> str | None:
    name = re.sub(r"^(HIGH|MEDIUM|LOW) RISK ", "", permit)
    kind = next((t for start, t in TYPES.items() if name.startswith(start)), None)
    if kind == "restaurant":
        return COUNTERS.get((identifier or "").upper(), kind)
    return kind


def parse(places: list[dict], portal: Portal) -> tuple[list[StagedEstablishment], Quality]:
    known = items(portal.code_set)
    quality = Quality()
    out = []
    for facility, program, inspections in _permits(places, quality):
        permit = _clean(program["PE_DESCRIPTION"]) or ""
        identifier = _clean(program["ProgramIdentifier"])
        kind = _type(permit, identifier)
        if kind is None:
            quality.unknown["permit_type"][permit] += 1
        risk = _RISK.search(permit)
        seating = _SEATING.match(permit)
        where = _CITY.match(_clean(facility["CityStateZip"]) or "")
        if where is None:
            quality.unknown["city_state_zip"][str(facility["CityStateZip"])] += 1
        attrs = {"facility_id": facility["FacilityId"]}
        if identifier:
            attrs["program_identifier"] = identifier
        if seating:
            attrs["seating_range"] = seating[1]
        out.append(
            StagedEstablishment(
                source_business_id=program["ProgramId"],
                name=_clean(facility["FacilityName"]) or "",
                address_line1=_address(facility["Address"]),
                locality=where and where["city"],
                region=where and where["state"],
                postal_code=where and where["zip"],
                country_code="US",
                establishment_type=kind or "other",
                native_type=permit,
                risk_level=risk[1].lower() if risk else "unknown",
                native_risk_category=risk[0] if risk else None,
                native_attributes=attrs,
                inspections=tuple(
                    sorted(
                        (_inspection(i, known, quality) for i in inspections),
                        key=lambda i: (i.inspection_date, i.source_inspection_id),
                    )
                ),
            )
        )
    return sorted(out, key=lambda e: e.source_business_id), quality
