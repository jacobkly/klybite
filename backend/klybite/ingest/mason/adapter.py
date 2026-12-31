"""Mason County places -> staged records. See SCHEMA.md for the source shape."""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.mason import CODE_SET, MOBILE, report
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

INSPECTIONS = {
    "1": ("Routine", "routine"),
    "2": ("Reinspection", "follow_up"),
    "3": ("Preoperational", "pre_opening"),
    "4": ("Illness Investigation", "complaint"),
    "5": ("Temporary", "other"),
    "6": ("Complaint", "complaint"),
    "7": ("Other", "other"),
}
RISK = {"High": "high", "Moderate": "medium", "Low": "low"}


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    reports_unread: Counter = field(default_factory=Counter)
    points_unexplained: int = 0
    totals_disagree: int = 0
    deleted: int = 0

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(20)) for k, c in self.unknown.items()},
            "reports_unread": dict(self.reports_unread),
            "points_unexplained": self.points_unexplained,
            "totals_disagree": self.totals_disagree,
            "deleted": self.deleted,
        }


def _clean(s: str | None) -> str | None:
    return re.sub(r"\s+", " ", s).strip() or None if s else None


def raw_records(places: list[dict]) -> list[tuple[str, dict]]:
    """One record per inspection. Each one holds the place as it was listed, like the source."""
    return [(f"inspection:{_id(p, v)}", v) for p in places for v in p["visits"]]


def _id(place: dict, visit: dict) -> str:
    return f"{place['key'].split('-')[0]}-{visit['id']}"


def _inspection(iid: str, v: dict, known: dict[str, Item], quality: Quality) -> StagedInspection:
    native, kind = INSPECTIONS.get(v["purposeofInspection"], (None, "other"))
    if native is None:
        quality.unknown["purpose"][str(v["purposeofInspection"])] += 1
    score = Decimal(v["totalPoint"]) if re.fullmatch(r"\d+", v["totalPoint"] or "") else None
    if score is None:
        quality.unknown["points"][str(v["totalPoint"])] += 1

    red = blue = None
    marked: list[report.Violation] = []
    kept = v["report"]
    if score == 0:
        red = blue = Decimal(0)
    elif kept and "unread" in kept:
        quality.reports_unread[kept["unread"]] += 1
    elif kept and kept["total"] != score:
        quality.totals_disagree += 1
    elif kept:
        found = report.violations(kept, known)
        if found is None:
            quality.points_unexplained += 1
            marked = [report.Violation(m["item"], m["title"], None) for m in kept["marked"]]
        else:
            red, blue, marked = Decimal(kept["red"]), Decimal(kept["blue"]), found

    rid = f"inspection:{iid}"
    return StagedInspection(
        source_inspection_id=iid,
        inspection_date=date.fromisoformat(v["inspectionDate"][:10]),
        inspection_type=kind,
        native_inspection_type=native,
        score=score,
        score_direction="lower_better",
        red_points=red,
        blue_points=blue,
        native_result=None,  # the report has points and no pass or fail
        result_normalized="unknown",
        closed_business=None,  # and no box for a closure
        record_ids=(rid,),
        violations=tuple(
            StagedViolation(
                source_violation_id=f"{iid}:{m.item}",
                severity=known[m.item].severity,
                points=m.points,
                native_code=m.item,
                original_text=m.title,
                record_id=rid,
            )
            for m in marked
        ),
    )


def parse(places: list[dict], today: date) -> tuple[list[StagedEstablishment], Quality]:
    known = items(CODE_SET)
    quality = Quality()
    out = []
    for p in places:
        visits = [v for v in p["visits"] if not v["isDeleted"]]
        if not visits:
            continue
        newest = max(visits, key=lambda v: (v["inspectionDate"], v["id"]))
        place = newest["place"]
        if place["isDeleted"]:
            quality.deleted += 1
            continue
        staged = [_inspection(_id(p, v), v, known, quality) for v in visits]
        future = [i for i in staged if i.inspection_date > today]
        if future:
            quality.unknown["date"].update(str(i.inspection_date) for i in future)
        risk = RISK.get(newest["riskCategory"] or "")
        if risk is None:
            quality.unknown["risk"][str(newest["riskCategory"])] += 1
        mobile = p["key"].split("-")[0] == MOBILE
        zip_code = re.match(r"\d{5}", place["estZipCode"] or "")
        out.append(
            StagedEstablishment(
                source_business_id=p["key"],
                name=_clean(place["estName"]) or "",
                # A food truck's address is often somebody's home.
                address_line1=None if mobile else _clean(place["estAddress"]),
                locality=_clean(place["estCity"]),
                region="WA",
                postal_code=zip_code[0] if zip_code and not mobile else None,
                country_code="US",
                establishment_type="food_truck" if mobile else "restaurant",
                native_type=newest["establishmentType"],
                risk_level=risk or "unknown",
                native_risk_category=newest["riskCategory"],
                native_attributes={"permit": place["permit"]},
                inspections=tuple(
                    sorted(
                        (i for i in staged if i.inspection_date <= today),
                        key=lambda i: (i.inspection_date, i.source_inspection_id),
                    )
                ),
            )
        )
    return sorted(out, key=lambda e: e.source_business_id), quality
