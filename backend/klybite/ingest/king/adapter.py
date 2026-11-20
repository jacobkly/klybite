"""King County r878-4sxa rows -> staged records. See SCHEMA.md for the source shape.

The source has one row per violation and repeats the business's current details on
every row. This groups rows by business, then by inspection serial.
"""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from datetime import date
from decimal import Decimal

from klybite.ingest.king import (
    INSPECTION_TYPES,
    LEGACY_INSPECTION_RESULTS,
    RISK_LEVELS,
    VIOLATION_TYPES,
)
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

TYPES = {
    "General Food Services": "restaurant",
    "General Food Service": "restaurant",
    "Limited Food Service": "restaurant",
    "Mobile Food Unit": "food_truck",
    "Grocery Store": "grocery",
    "Meat/Fish Market": "market",
    "Bakery": "bakery",
    "Catering Operation": "caterer",
    "School Lunch Program": "school_lunch",
    "Nonprofit Institution": "institution",
    "Commissary Kitchen": "commissary",
    "Commissary Kitchen Exempt from": "commissary",
    "Bed and Breakfast Operation": "lodging",
}
RESULTS = {"Satisfactory": "pass", "Unsatisfactory": "fail", "Complete": "not_applicable"}
# Legacy results are kept as published. Most say the visit wasn't a health outcome.
RESULTS |= dict.fromkeys(LEGACY_INSPECTION_RESULTS, "not_applicable") | {
    "In Compliance": "pass",
    "Not In Compliance": "fail",
}
_CODE = re.compile(r"^(\d{3,4})\s*-\s*")


def _dec(v: str | None) -> Decimal | None:
    return None if v is None or v == "" else Decimal(v)


def violation_code(description: str | None) -> str | None:
    m = _CODE.match(description or "")
    return m.group(1) if m else None


def record_ids(rows: list[dict]) -> list[str]:
    """A stable id per row, since the source has none.

    Built from the fields that identify a violation within an inspection, plus an
    occurrence index in case the same violation is listed twice. Business fields like
    the grade are left out, so a grade change gives the same id with a new hash.
    """
    seen: dict[str, int] = defaultdict(int)
    out = []
    for r in rows:
        if r.get("violation_type") or r.get("violation_description"):
            key = "\x1f".join(
                r.get(k) or ""
                for k in ("violation_type", "violation_description", "violation_points")
            )
            h = hashlib.sha256(key.encode()).hexdigest()[:16]
        else:
            h = "none"
        base = f"{r['inspection_serial_num']}:{h}"
        out.append(f"{base}:{seen[base]}")
        seen[base] += 1
    return out


def _inspection(serial: str, rows: list[tuple[str, dict]]) -> StagedInspection:
    first = rows[0][1]
    violations = []
    red = blue = Decimal(0)
    for rid, r in rows:
        vtype, desc = r.get("violation_type"), r.get("violation_description")
        if not (vtype or desc):
            continue
        points = _dec(r.get("violation_points"))
        if vtype == "RED":
            red += points or 0
        elif vtype == "BLUE":
            blue += points or 0
        violations.append(
            StagedViolation(
                source_violation_id=rid.split(":", 1)[1],
                severity=VIOLATION_TYPES.get(vtype or "", "unknown"),
                points=points,
                native_code=violation_code(desc),
                original_text=desc or "",
                record_id=rid,
            )
        )
    closed = any(r.get("inspection_closed_business") == "Yes" for _, r in rows)
    native_result = first.get("inspection_result")
    return StagedInspection(
        source_inspection_id=serial,
        inspection_date=date.fromisoformat(first["inspection_date"][:10]),
        inspection_type=INSPECTION_TYPES.get(first["inspection_type"], "other"),
        native_inspection_type=first["inspection_type"],
        score=_dec(first.get("inspection_score")),
        score_direction="lower_better",
        red_points=red,
        blue_points=blue,
        native_result=native_result,
        result_normalized="closed" if closed else RESULTS.get(native_result or "", "unknown"),
        closed_business=closed,
        record_ids=tuple(rid for rid, _ in rows),
        violations=tuple(violations),
    )


def parse(rows: list[dict], ids: list[str] | None = None) -> list[StagedEstablishment]:
    ids = ids or record_ids(rows)
    by_business: dict[str, dict[str, list[tuple[str, dict]]]] = defaultdict(
        lambda: defaultdict(list)
    )
    for rid, r in zip(ids, rows, strict=True):
        by_business[r["business_id"]][r["inspection_serial_num"]].append((rid, r))

    out = []
    for business_id in sorted(by_business):
        serials = by_business[business_id]
        inspections = sorted(
            (_inspection(s, rs) for s, rs in serials.items()),
            key=lambda i: (i.inspection_date, i.source_inspection_id),
        )
        # Business fields are the same on every row. Take them from the newest one.
        latest = max(
            (r for rs in serials.values() for _, r in rs),
            key=lambda r: (r["inspection_date"], r["inspection_serial_num"]),
        )
        risk = latest.get("risk_category")
        classification = latest.get("classification")
        attrs = {
            k: latest[k]
            for k in ("seating_range", "parcel_number", "program_identifier")
            if latest.get(k)
        }
        out.append(
            StagedEstablishment(
                source_business_id=business_id,
                name=latest["name"],
                address_line1=latest.get("address"),
                locality=latest.get("city"),
                region="WA",
                postal_code=latest.get("zip_code"),
                country_code="US",
                establishment_type=TYPES.get(classification or "", "other"),
                native_type=classification,
                risk_level=RISK_LEVELS.get(risk or "", "unknown"),
                native_risk_category=risk,
                native_attributes=attrs,
                published_rating=latest.get("grade"),
                inspections=tuple(inspections),
            )
        )
    return out
