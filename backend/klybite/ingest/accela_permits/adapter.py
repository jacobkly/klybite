"""The permit list, permit pages and reports -> staged records. See SCHEMA.md.

One permit is one Klybite place, the same as Pierce County. The page has the date, type and
result of each inspection. Violations only come from a typed report, and only when it reads
whole and belongs to that inspection. The department publishes no scores, so the two counts
the state's rules are about are ours, and go in the fields for that.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from functools import cache

from klybite.ingest import violation_codes
from klybite.ingest.accela import clean, happened
from klybite.ingest.accela_permits import Portal, report
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

# As published, in lower case. The site's old and new systems name them differently, and
# spell a few in more than one way.
INSPECTIONS = {
    "inspection": "routine",
    "routine inspection": "routine",
    "follow-up inspection": "follow_up",
    "follow-up inspection on-site": "follow_up",
    "follow-up inspection off site": "follow_up",
    "pre-operation/assessment": "pre_opening",
    "investigation": "complaint",
    "after corrections": "other",
    "epidemiology": "other",
    "plan reviews": "other",
    "consulation/encounter": "other",  # their spelling
}
RESULTS = {
    "compliant": "pass",
    "passed": "pass",
    "follow up inspection scheduled": "fail",
    "follow-up required": "fail",
}
_ADDRESS = re.compile(r"(.*),\s*([^,]*?)\s+(?:ID|IDAHO)\s+(\d{5})(?:-?\d{4})?", re.I)


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    reports_read: int = 0
    reports_unread: Counter = field(default_factory=Counter)

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
            "reports_read": self.reports_read,
            "reports_unread": dict(self.reports_unread),
        }


@cache
def _items(code_set: str) -> dict[str, violation_codes.Code]:
    """Item number -> its line on the form."""
    found = next(s for s in violation_codes.read().code_sets if s.code_set == code_set)
    return {c.code: c for c in found.codes}


def _known(listing: list[dict], places: dict[str, dict]) -> Iterator[tuple[str, dict, dict]]:
    for row in sorted(listing, key=lambda r: r["Record Number"]):
        if row["Record Number"] in places:
            yield row["Record Number"], row, places[row["Record Number"]]


def _reports(place: dict) -> dict[str, list[dict]]:
    """Inspection number -> its reports. One nobody could read has no number."""
    out = defaultdict(list)
    for _, kept in sorted(place["reports"].items()):
        out[kept.get("id") or ""].append(kept)
    return out


def raw_records(listing: list[dict], places: dict[str, dict]) -> list[tuple[str, dict]]:
    """One record per permit and one per inspection, so a new inspection leaves the older
    ones alone."""
    out = []
    for permit, row, place in _known(listing, places):
        about = {k: v for k, v in place["page"].items() if k != "inspections"}
        out.append((f"place:{permit}", {"listing": row, "page": about}))
        reports = _reports(place)
        for i in place["page"]["inspections"]:
            record = {"permit": permit, "inspection": i, "reports": reports.get(i["id"], [])}
            out.append((f"inspection:{permit}:{i['id']}", record))
    return out


def _read(row: dict, kept: list[dict]) -> report.Report:
    """The report behind one row of the page. Raises Unread when anything disagrees."""
    found = {report.parse(k) for k in kept}
    if len(found) > 1:
        raise report.Unread("two reports that disagree")
    one = found.pop()
    if one.day.isoformat() != row["date"]:
        raise report.Unread("the page shows another day")
    return one


def _violations(rid: str, found: report.Report, code_set: str) -> Iterator[StagedViolation]:
    for v in found.violations:
        item = _items(code_set)[v.item]
        yield StagedViolation(
            source_violation_id=f"{rid}:{v.item}",
            severity=item.severity,
            points=None,
            native_code=v.item,
            original_text=item.official,
            record_id=rid,
        )


def _inspection(
    permit: str, row: dict, kept: list[dict], portal: Portal, quality: Quality
) -> StagedInspection:
    rid = f"inspection:{permit}:{row['id']}"
    kind = INSPECTIONS.get(clean(row["type"]).lower())
    outcome = RESULTS.get(clean(row["result"]).lower())
    if kind is None:
        quality.unknown["inspection_type"][row["type"]] += 1
    if outcome is None:
        quality.unknown["result"][row["result"]] += 1

    found = None
    # A follow-up's report ticks the old violations again, fixed or not. So only the result
    # says how that visit went.
    kept = [k for k in kept if k.get("purpose") != "Follow-up Inspection"]
    if kept and kind != "follow_up":
        try:
            found = _read(row, kept)
            quality.reports_read += 1
        except report.Unread as e:
            quality.reports_unread[str(e)] += 1
    return StagedInspection(
        source_inspection_id=f"{permit}:{row['id']}",
        inspection_date=date.fromisoformat(row["date"]),
        inspection_type=kind or "other",
        native_inspection_type=row["type"],
        score=None,
        score_direction=None,
        red_points=None,
        blue_points=None,
        native_result=row["result"],
        result_normalized=outcome or "unknown",
        closed_business=None,
        record_ids=(rid,),
        violations=tuple(_violations(rid, found, portal.code_set)) if found else (),
        red_points_low=found and Decimal(found.risk_factor),
        red_points_high=found and Decimal(found.risk_factor),
        blue_points_worked_out=found and Decimal(found.good_practice),
    )


def parse(
    listing: list[dict], places: dict[str, dict], portal: Portal, today: date
) -> tuple[list[StagedEstablishment], Quality]:
    quality = Quality()
    out = []
    for permit, row, place in _known(listing, places):
        reports = _reports(place)
        for kept in reports.get("", ()):
            quality.reports_unread[kept.get("error", "not the usual form")] += 1

        address = clean(row["Address"])
        found = _ADDRESS.fullmatch(address)
        street, city, zip_code = found.groups() if found else (None, None, None)
        if address and not found:
            quality.unknown["address"][address] += 1

        staged = []
        for r in place["page"]["inspections"]:
            if not happened(r):
                continue
            if r["date"] > today.isoformat():
                quality.unknown["date"][r["date"]] += 1
                continue
            staged.append(_inspection(permit, r, reports.get(r["id"], []), portal, quality))
        out.append(
            StagedEstablishment(
                source_business_id=permit,
                name=clean(row["Project Name"]),
                address_line1=street or None,
                locality=city or None,
                region=portal.state if found else None,
                postal_code=zip_code,
                country_code="US",
                establishment_type="other",  # every permit has the same type
                native_type=place["page"]["type"] or None,
                risk_level="unknown",
                native_risk_category=None,
                inspections=tuple(
                    sorted(staged, key=lambda i: (i.inspection_date, i.source_inspection_id))
                ),
            )
        )
    return out, quality
