"""Klybite tier for Idaho, method kly-id-v1. The parameters live in the rating_method row,
the rule lives here and in the methodology doc.

It's Washington's method in Idaho's units. Idaho gives an inspection a risk factor score that
counts its serious violations, with a repeat counted once more, where Washington gives red
points. In Washington one red violation is typically 10 points, so one risk factor weighs as
much as 10 red points and the cuts are Washington's divided by 10. Good retail practices are
Idaho's blue points, and neither counts toward the letter.

Two things differ, because Idaho inspects differently:

- Idaho asks for one inspection a year, so the window is 36 months instead of 24. No district
  publishes a risk level, so every place uses its newest 3, like an unknown one in Washington.
- Two follow-ups only cap a place at C after an inspection above 3. That's the state's limit
  (IDAPA 16.02.19.841) for a medium risk place before someone has to come back. Below it a
  return visit is up to the department. Idaho Falls makes one for a single violation and
  Pocatello rarely does, and the same kitchen should get the same letter.
"""

from __future__ import annotations

from datetime import date

from klybite.ratings import Insp, kly_wa
from klybite.ratings.kly_wa import Params, Tier

VERSION = "kly-id-v1"
RED_POINTS = 10  # what one risk factor violation weighs in Washington's red points
TREND_POINTS = kly_wa.TREND_POINTS / RED_POINTS

# An inspection's red points are its risk factor score, see ingest/paragon/SCHEMA.md
rate = kly_wa.rate


def trend(
    history: list[Insp], risk_level: str, current: Tier, as_of: date, p: Params
) -> tuple[date, Tier, str]:
    return kly_wa.trend(history, risk_level, current, as_of, p, points=TREND_POINTS)
