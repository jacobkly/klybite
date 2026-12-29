"""Rating engines, table driven. Pure functions, no database."""

import json
from dataclasses import replace
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest

from klybite.ratings import Insp, king_placard, kly_wa

AS_OF = date(2026, 11, 19)
MIGRATIONS = Path(__file__).parents[2] / "supabase" / "migrations"


def params() -> kly_wa.Params:
    sql = (MIGRATIONS / "20261119234801_king_county_reference.sql").read_text()
    start = sql.index("'{", sql.index("insert into rating_method")) + 1
    end = sql.index("}'::jsonb", start) + 1
    return kly_wa.Params.from_json(json.loads(sql[start:end]))


def ins(d: str, red=0, type="routine", closed=False, score=None) -> Insp:
    red = Decimal(red)
    return Insp(uuid4(), date.fromisoformat(d), type, red if score is None else score, red, closed)


# --- King placard reproduction ---------------------------------------------------


@pytest.mark.parametrize(
    ("risk", "reds", "grade"),
    [
        ("high", [0, 0, 5, 10], "Excellent"),  # 3.75
        ("high", [0, 0, 5, 15], "Good"),  # 5
        ("high", [10, 20, 20, 15], "Good"),  # 16.25
        ("high", [10, 20, 20, 20], "Okay"),  # 17.5
        ("medium", [0, 0], "Excellent"),
        ("medium", [5, 5], "Good"),
        ("low", [10, 0], "Good"),
        ("low", [10, 5], "Okay"),
    ],
)
def test_placard_cuts(risk, reds, grade):
    history = [ins(f"2026-0{i + 1}-01", r) for i, r in enumerate(reds)]
    assert king_placard.reproduce(history, risk, AS_OF)[0] == grade


def test_placard_uses_only_the_newest_routines():
    history = [ins("2020-01-01", 90), ins("2026-01-01", 0), ins("2026-06-01", 0)]
    value, used = king_placard.reproduce(history, "medium", AS_OF)
    assert value == "Excellent"
    assert used == [history[2].id, history[1].id]


def test_placard_ignores_follow_ups_and_unscored():
    history = [
        ins("2026-01-01", 0),
        ins("2026-02-01", 0),
        ins("2026-03-01", 50, type="follow_up"),
        Insp(uuid4(), date(2026, 4, 1), "routine", None, Decimal(50), False),
    ]
    assert king_placard.reproduce(history, "low", AS_OF)[0] == "Excellent"


def test_placard_closure_window():
    recent = [ins("2026-01-01"), ins("2026-09-01", closed=True, type="follow_up")]
    assert king_placard.reproduce(recent, "low", AS_OF)[0] == "Needs To Improve"
    old = [ins("2026-01-01"), ins("2026-08-01", closed=True, type="follow_up")]
    assert king_placard.reproduce(old, "low", AS_OF)[0] == "Excellent"


def test_placard_unknown_risk_and_empty():
    assert king_placard.reproduce([ins("2026-01-01")], "unknown", AS_OF) == (None, [])
    assert king_placard.reproduce([], "high", AS_OF) == (None, [])


def test_placard_ignores_the_future():
    history = [ins("2026-01-01"), ins("2027-01-01", 90)]
    assert king_placard.reproduce(history, "low", AS_OF)[0] == "Excellent"


# --- Klybite tier ----------------------------------------------------------------


def test_params_parse_from_the_migration():
    p = params()
    assert p.window_months == 24 and p.inspections_by_risk["unknown"] == 3


@pytest.mark.parametrize(
    ("reds", "tier", "metric"),
    [
        ([0, 10], "A", "5.00"),
        ([0, 11], "B", "5.50"),
        ([15, 15], "B", "15.00"),
        ([30, 40], "C", "35.00"),
        ([40, 40], "D", "40.00"),
    ],
)
def test_tier_thresholds(reds, tier, metric):
    history = [ins(f"2026-0{i + 1}-01", r) for i, r in enumerate(reds)]
    t = kly_wa.rate(history, "medium", AS_OF, params())
    assert (t.tier, t.metric) == (tier, Decimal(metric))
    assert t.confidence == "high" and t.override_reason is None


def test_new_when_too_few_inspections_in_window():
    history = [ins("2024-01-01", 0), ins("2026-01-01", 0)]  # first is outside 24 months
    t = kly_wa.rate(history, "high", AS_OF, params())
    assert (t.tier, t.metric, t.confidence) == ("NEW", None, "low")


def test_unknown_red_points_are_left_out_and_never_count_as_zero():
    known = [ins("2026-06-01", 30), ins("2026-01-01", 30)]
    unknown = replace(ins("2026-09-01", 0, score=Decimal(45)), red_points=None)
    t = kly_wa.rate([unknown, *known], "medium", AS_OF, params())
    assert t.metric == Decimal("30.00") and unknown.id not in t.used
    assert kly_wa.rate([unknown, known[0]], "medium", AS_OF, params()).tier == "NEW"


def test_window_edge_is_inclusive():
    history = [ins("2024-11-19", 0), ins("2026-01-01", 0)]
    assert kly_wa.rate(history, "low", AS_OF, params()).tier == "A"


def test_metric_rounds_half_up():
    history = [ins("2026-01-01", 5), ins("2026-02-01", 0), ins("2026-03-01", 0)]
    t = kly_wa.rate(history, "unknown", AS_OF, params())
    assert t.metric == Decimal("1.67") and t.confidence == "medium"


def test_partial_window_is_medium_confidence():
    history = [ins("2026-01-01"), ins("2026-02-01"), ins("2026-03-01")]
    t = kly_wa.rate(history, "high", AS_OF, params())
    assert (t.tier, t.confidence, len(t.used)) == ("A", "medium", 3)


@pytest.mark.parametrize("flip", [False, True])
def test_two_on_one_day_count_once_by_the_worse_one(flip):
    # A real case from Snohomish County: 25 red points and 0 on the same day
    day = [ins("2026-04-08", 25), ins("2026-04-08", 0)]
    older = ins("2025-04-08", 5)
    t = kly_wa.rate([older, *(reversed(day) if flip else day)], "medium", AS_OF, params())
    assert t.used == [day[0].id, older.id]
    assert (t.tier, t.metric) == ("B", Decimal("15.00"))


def test_one_day_is_not_enough_for_a_letter():
    history = [ins("2026-04-08", 0), ins("2026-04-08", 0)]
    assert kly_wa.rate(history, "low", AS_OF, params()).tier == "NEW"


def test_same_day_with_unknown_red_points_uses_the_known_one():
    known = ins("2026-04-08", 10)
    unknown = replace(ins("2026-04-08", 0, score=Decimal(45)), red_points=None)
    t = kly_wa.rate([unknown, known, ins("2025-04-08", 0)], "low", AS_OF, params())
    assert t.used[0] == known.id and t.metric == Decimal("5.00")


def test_recent_closure_forces_d():
    history = [ins("2026-01-01"), ins("2026-02-01"), ins("2026-10-01", closed=True)]
    t = kly_wa.rate(history, "low", AS_OF, params())
    assert (t.tier, t.override_reason) == ("D", "recent_closure")


def test_repeat_followups_cap_at_c():
    history = [
        ins("2026-01-01"),
        ins("2026-06-01"),
        ins("2026-06-15", type="follow_up"),
        ins("2026-07-01", type="follow_up"),
    ]
    t = kly_wa.rate(history, "low", AS_OF, params())
    assert (t.tier, t.override_reason) == ("C", "repeat_followups")


def test_one_followup_is_no_cap():
    history = [ins("2026-01-01"), ins("2026-06-01"), ins("2026-06-15", type="follow_up")]
    assert kly_wa.rate(history, "low", AS_OF, params()).tier == "A"


def test_percentiles_with_ties():
    a, b, c, d = uuid4(), uuid4(), uuid4(), uuid4()
    got = kly_wa.percentiles(
        {a: Decimal(0), b: Decimal(0), c: Decimal("3.33"), d: Decimal("16.25")}
    )
    assert got == {a: 100, b: 100, c: 50, d: 25}


# --- Trend ---------------------------------------------------------------------


def _trend(history):
    p = params()
    current = kly_wa.rate(history, "medium", AS_OF, p)
    return kly_wa.trend(history, "medium", current, AS_OF, p)


def test_trend_improving_compares_with_a_year_ago():
    history = [
        ins("2024-12-01", 40),
        ins("2025-06-01", 40),
        ins("2026-03-01", 0),
        ins("2026-09-01", 0),
    ]
    then, past, direction = _trend(history)
    assert then == date(2025, 11, 19)
    assert past.tier == "D" and direction == "improving"


def test_trend_declining_and_steady():
    worse = [ins("2025-01-01"), ins("2025-06-01"), ins("2026-03-01", 30), ins("2026-09-01", 30)]
    assert _trend(worse)[2] == "declining"
    same = [ins("2025-01-01", 5), ins("2025-06-01"), ins("2026-03-01", 5), ins("2026-09-01")]
    assert _trend(same)[2] == "steady"


def test_trend_needs_a_rating_a_year_ago():
    _, past, direction = _trend([ins("2026-03-01"), ins("2026-09-01")])
    assert past.tier == "NEW" and direction == "not_enough_data"
