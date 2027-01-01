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
    # Red points we worked out, where the county publishes none. See the methodology doc.
    red_low: Decimal | None = None
    red_high: Decimal | None = None
    # What a second score counts: blue points in Washington, good practices in Idaho
    blue_points: Decimal | None = None
    blue_worked_out: Decimal | None = None  # where the source publishes no such score


# What to select from `inspection i` for an Insp, in the order of its fields
INSP_COLUMNS = """i.id, i.inspection_date, i.inspection_type, i.score, i.red_points,
  coalesce(i.closed_business, false),
  coalesce(i.result_normalized in ('fail', 'closed'), false),
  i.red_points_low, i.red_points_high, i.blue_points, i.blue_points_worked_out"""
# Which inspections have points, from the county or worked out by us
SCORED = "(i.score is not null or i.red_points_low is not null)"


def routine(history: list[Insp]) -> list[Insp]:
    """Scored routine inspections, newest first. Follow-ups and educational visits never count."""
    return sorted(
        (i for i in history if i.type == "routine" and i.score is not None),
        key=lambda i: (i.date, str(i.id)),
        reverse=True,
    )
