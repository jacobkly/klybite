"""Klybite tier for Idaho, method kly-id-v1. The parameters live in the rating_method row,
the rule lives here and in the methodology doc.

Idaho gives an inspection two scores and no points. One counts the risk factor violations,
the other counts good retail practices, and a repeat counts once more in each. State rules
(IDAPA 16.02.19.841) set how high each may be before someone has to come back. For a
medium risk place that's above 3 risk factors or above 6 good practices, so one risk factor
weighs as much as two good practices.

- An inspection's metric is its risk factor score or half its good practice score, whichever
  is higher.
- Idaho asks for one inspection a year, so the window is 36 months instead of 24, and every
  place uses its newest 3.
- A up to 1, B up to 3, C up to 5, D above.
- Two follow-ups only cap a place at C after an inspection above 3, the medium risk limit.
  Below it a return visit is up to the department. Idaho Falls makes one for a single
  violation and Pocatello rarely does, and the same kitchen should get the same letter.

Everything else works the same as in Washington: one day counts once, fewer than 2 gives NEW,
and the rules for closures and failed inspections without a score.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from decimal import Decimal

from klybite.ratings import Insp, kly_wa
from klybite.ratings.kly_wa import Params, Tier

VERSION = "kly-id-v1"
TREND_POINTS = Decimal(1)  # one violation more or less on average is a change


def metric(risk_factor: Decimal | None, good_practice: Decimal | None) -> Decimal | None:
    """None unless both scores are known."""
    if risk_factor is None or good_practice is None:
        return None
    return max(risk_factor, good_practice / 2)


def _measured(history: list[Insp]) -> list[Insp]:
    """With the metric where kly-wa has red points. Where the department publishes no scores,
    both are counted from the report, and there's only one way to count them."""
    out = []
    for i in history:
        ours = metric(i.red_low, i.blue_worked_out)
        official = metric(i.red_points, i.blue_points)
        out.append(replace(i, red_points=official, red_low=ours, red_high=ours))
    return out


def rate(history: list[Insp], risk_level: str, as_of: date, p: Params) -> Tier:
    return kly_wa.rate(_measured(history), risk_level, as_of, p)


def trend(
    history: list[Insp], risk_level: str, current: Tier, as_of: date, p: Params
) -> tuple[date, Tier, str]:
    return kly_wa.trend(_measured(history), risk_level, current, as_of, p, points=TREND_POINTS)
