"""Klybite tier, method kly-wa-v3. The parameters live in the rating_method row,
the rule lives here and in the methodology doc.

- Take scored routine inspections from the last 24 months, newest first. One whose red
  points we don't know is left out, never counted as 0.
- One day counts once. With two or more on the same day, the one with the most red
  points counts and the others don't.
- Fewer than 2 gives NEW.
- If a failed one without red points would be among those used, there's no letter
  (UNRATED, missing_points) until we have its points or newer ones push it out.
- Where the county publishes no points, we work them out from the state form. Some items
  can be worth two amounts. Then the rule runs with the lowest and with the highest points,
  and there's only a letter when both agree (UNRATED, unclear_points when they don't).
- Use the newest N (by risk: high 4, medium 2, low 2, unknown 3). The metric is
  their average red (critical) points.
- A up to 5, B up to 15, C up to 35, D above.
- Closed in the last 90 days forces D (recent_closure).
- Two or more follow-ups within 90 days after a counted inspection caps at C
  (repeat_followups).
- Confidence is high when we had all N inspections and know the risk level,
  medium otherwise.
"""

from __future__ import annotations

import bisect
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from klybite.ratings import Insp, routine

VERSION = "kly-wa-v3"
TIER_ORDER = ["A", "B", "C", "D"]
TREND_MONTHS = 12
TREND_POINTS = Decimal(5)  # change in avg red points that counts as improving or declining


@dataclass(frozen=True)
class Params:
    window_months: int
    min_routine_inspections: int
    inspections_by_risk: dict[str, int]
    tier_max_metric: dict[str, float]
    closure_days: int
    closure_tier: str
    followup_window_days: int
    followup_min_count: int
    followup_cap_tier: str
    # Only follow-ups after an inspection with more points than this count. None is all of them
    followup_over: float | None = None

    @classmethod
    def from_json(cls, p: dict) -> Params:
        fields = cls.__dataclass_fields__.keys()
        optional = {"followup_over"} - p.keys()
        return cls(**{k: p[k] for k in fields - optional})


@dataclass(frozen=True)
class Tier:
    tier: str
    metric: Decimal | None
    used: list[UUID]
    confidence: str
    override_reason: str | None


def months_ago(d: date, months: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 - months, 12)
    m += 1
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m, day)
        except ValueError:
            continue
    raise AssertionError


def worst_per_day(newest_first: list[Insp]) -> list[Insp]:
    """One inspection a day, the one with the most red points. Keeps the order."""
    days: dict[date, Insp] = {}
    for i in newest_first:
        kept = days.get(i.date)
        if kept is None or (i.red_points, i.score) > (kept.red_points, kept.score):
            days[i.date] = i
    return list(days.values())


def missing_points(history: list[Insp]) -> set[date]:
    """Days of failed or closing routine inspections whose red points we don't know."""
    return {
        i.date
        for i in history
        if i.type == "routine"
        and (i.failed or i.closed)
        and (i.score is None or i.red_points is None)
    }


def rate(history: list[Insp], risk_level: str, as_of: date, p: Params) -> Tier:
    if all(i.red_low is None for i in history):
        return _rate(history, risk_level, as_of, p)
    low, high = (
        _rate([_with_points(i, side) for i in history], risk_level, as_of, p)
        for side in ("red_low", "red_high")
    )
    if low.tier != high.tier:
        return Tier("UNRATED", None, high.used, "low", "unclear_points")
    # The letter is sure, but the average behind it is only known when both are the same
    return high if low.metric == high.metric else replace(high, metric=None)


def _with_points(i: Insp, side: str) -> Insp:
    points = getattr(i, side)
    return i if points is None else replace(i, score=points, red_points=points)


def _rate(history: list[Insp], risk_level: str, as_of: date, p: Params) -> Tier:
    history = [i for i in history if i.date <= as_of]
    start = months_ago(as_of, p.window_months)
    recent = worst_per_day(
        [i for i in routine(history) if i.date >= start and i.red_points is not None]
    )
    n = p.inspections_by_risk.get(risk_level, p.inspections_by_risk["unknown"])
    missing = {d for d in missing_points(history) if d >= start}
    days = sorted({i.date for i in recent} | missing, reverse=True)
    if len(days) < p.min_routine_inspections:
        return Tier("NEW", None, [i.id for i in recent], "low", None)

    closed_since = as_of - timedelta(days=p.closure_days)
    closed = any(i.closed and i.date >= closed_since for i in history)
    if missing & set(days[:n]):
        # An average without the failed one would look better than the place did
        used = [i.id for i in recent if i.date in days[:n] and i.date not in missing]
        if closed:
            return Tier(p.closure_tier, None, used, "low", "recent_closure")
        return Tier("UNRATED", None, used, "low", "missing_points")

    used = recent[:n]
    metric = sum((i.red_points for i in used), Decimal(0)) / len(used)
    metric = metric.quantize(Decimal("0.01"), ROUND_HALF_UP)
    tier = next((t for t in TIER_ORDER[:-1] if metric <= Decimal(str(p.tier_max_metric[t]))), "D")

    override = None
    if closed:
        tier, override = p.closure_tier, "recent_closure"
    else:
        followups = [i.date for i in history if i.type == "follow_up"]
        window = timedelta(days=p.followup_window_days)
        for u in used:
            if p.followup_over is not None and u.red_points <= Decimal(str(p.followup_over)):
                continue
            if sum(u.date < f <= u.date + window for f in followups) >= p.followup_min_count:
                if TIER_ORDER.index(tier) < TIER_ORDER.index(p.followup_cap_tier):
                    tier, override = p.followup_cap_tier, "repeat_followups"
                break

    # The risk level doesn't matter where every place uses the same number
    same = len(set(p.inspections_by_risk.values())) == 1
    known = same or risk_level in ("high", "medium", "low")
    confidence = "high" if len(used) == n and known else "medium"
    return Tier(tier, metric, [i.id for i in used], confidence, override)


def trend(
    history: list[Insp],
    risk_level: str,
    current: Tier,
    as_of: date,
    p: Params,
    *,
    points: Decimal = TREND_POINTS,
) -> tuple[date, Tier, str]:
    """The tier 12 months before as_of, and whether the place is improving, steady or
    declining. Compares the average red points now and then."""
    then = months_ago(as_of, TREND_MONTHS)
    past = rate(history, risk_level, then, p)
    if current.metric is None or past.metric is None:
        return then, past, "not_enough_data"
    diff = current.metric - past.metric
    if diff <= -points:
        return then, past, "improving"
    if diff >= points:
        return then, past, "declining"
    return then, past, "steady"


def percentiles(metrics: dict[UUID, Decimal]) -> dict[UUID, int]:
    """Share of rated places whose metric is greater than or equal to this one, 0 to 100.

    Place vs place on the same 24 month average. 100 means nobody did better.
    """
    values = sorted(metrics.values())
    total = len(values)
    out = {}
    for k, m in metrics.items():
        at_least = total - bisect.bisect_left(values, m)
        out[k] = int((Decimal(100 * at_least) / total).quantize(Decimal(1), ROUND_HALF_UP))
    return out
