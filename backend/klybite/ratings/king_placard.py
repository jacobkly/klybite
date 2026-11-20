"""Reproduce King County's published placard from inspections.

This is a check on our data, never a replacement for the published grade. The rule
is the official one from kingcounty.gov, with the tweaks the T6 spike found match
best (97.7% agreement on Nov 19, 2026):

- Risk III (high): average red points over the last 4 scored routine inspections.
  Excellent up to 3.75, Good up to 16.25, Okay above.
- Risk I and II: average over the last 2. Excellent at 0, Good up to 5, Okay above.
- No age limit on those inspections.
- Needs To Improve if the place was closed in the last 90 days.
- Unknown risk: not reproducible.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from klybite.ratings import Insp, routine

WINDOW = {"high": 4, "medium": 2, "low": 2}
CUTS = {
    "high": (Decimal("3.75"), Decimal("16.25")),
    "medium": (Decimal(0), Decimal(5)),
    "low": (Decimal(0), Decimal(5)),
}
CLOSURE_DAYS = 90
RANKED = ("Excellent", "Good", "Okay", "Needs To Improve")


def reproduce(history: list[Insp], risk_level: str, as_of: date) -> tuple[str | None, list[UUID]]:
    if risk_level not in WINDOW:
        return None, []
    history = [i for i in history if i.date <= as_of]
    used = routine(history)[: WINDOW[risk_level]]
    if not used:
        return None, []
    if any(i.closed and i.date >= as_of - timedelta(days=CLOSURE_DAYS) for i in history):
        return "Needs To Improve", [i.id for i in used]
    avg = sum((i.red_points or 0 for i in used), Decimal(0)) / len(used)
    excellent, good = CUTS[risk_level]
    grade = "Excellent" if avg <= excellent else "Good" if avg <= good else "Okay"
    return grade, [i.id for i in used]
