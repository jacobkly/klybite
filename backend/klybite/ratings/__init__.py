"""Rating engines. Pure functions over an inspection history, plus the code that
loads histories from the database and writes results (store.py)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID


@dataclass(frozen=True)
class Insp:
    id: UUID
    date: date
    type: str  # normalized inspection_type
    score: Decimal | None
    red_points: Decimal | None
    closed: bool
    failed: bool = False  # the health department's own result was a fail


# What to select from `inspection i` for an Insp, in the order of its fields
INSP_COLUMNS = """i.id, i.inspection_date, i.inspection_type, i.score, i.red_points,
  coalesce(i.closed_business, false),
  coalesce(i.result_normalized in ('fail', 'closed'), false)"""


def routine(history: list[Insp]) -> list[Insp]:
    """Scored routine inspections, newest first. Follow-ups and educational visits never count."""
    return sorted(
        (i for i in history if i.type == "routine" and i.score is not None),
        key=lambda i: (i.date, str(i.id)),
        reverse=True,
    )
