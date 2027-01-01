"""Staged records: what every adapter hands the normalizer.

Adapters turn source rows into these. Nothing here is specific to a jurisdiction.
Values copied from the source keep their original text in the `native_*` fields.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal


@dataclass(frozen=True)
class StagedViolation:
    source_violation_id: str  # source key, or a stable synthesized key
    severity: str  # critical | non_critical | unknown
    points: Decimal | None
    native_code: str | None
    original_text: str  # exactly as published
    record_id: str  # raw record this came from


@dataclass(frozen=True)
class StagedInspection:
    source_inspection_id: str
    inspection_date: date
    inspection_type: str  # routine | follow_up | complaint | pre_opening | consultation | other
    native_inspection_type: str | None  # None when the source doesn't publish a type
    score: Decimal | None
    score_direction: str | None
    red_points: Decimal | None
    blue_points: Decimal | None
    native_result: str | None
    result_normalized: str
    closed_business: bool | None  # None when the source doesn't publish closures
    record_ids: tuple[str, ...]
    violations: tuple[StagedViolation, ...] = ()
    # Red points worked out from the state form, for a county that publishes no points at all.
    # Both are the same when the form leaves no doubt. The county's own fields above stay None.
    red_points_low: Decimal | None = None
    red_points_high: Decimal | None = None
    # The same for the second score, which Idaho's rules count apart.
    blue_points_worked_out: Decimal | None = None


@dataclass(frozen=True)
class StagedEstablishment:
    source_business_id: str
    name: str  # exactly as published
    address_line1: str | None
    locality: str | None
    region: str | None
    postal_code: str | None
    country_code: str
    establishment_type: str
    native_type: str | None
    risk_level: str  # high | medium | low | unknown
    native_risk_category: str | None
    native_attributes: dict = field(default_factory=dict)
    # The source's own current rating, as published. "" when it shows none right now, None when
    # the source says nothing about ratings.
    published_rating: str | None = None
    inspections: tuple[StagedInspection, ...] = ()
