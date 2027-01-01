"""Rating engines, table driven. Pure functions, no database."""

import json
from dataclasses import replace
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest

from klybite.ratings import Insp, king_placard, kly_id, kly_wa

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


def failed(d: str, closed=False) -> Insp:
    """A failed routine inspection whose points we don't have."""
    return Insp(uuid4(), date.fromisoformat(d), "routine", None, None, closed, failed=True)


def test_a_failed_one_without_points_holds_the_letter_back():
    known = [ins("2026-01-01"), ins("2025-06-01")]
    t = kly_wa.rate([failed("2026-06-01"), *known], "medium", AS_OF, params())
    assert (t.tier, t.metric, t.override_reason) == ("UNRATED", None, "missing_points")
    assert t.used == [known[0].id]
    # A score without red points is just as unknown
    scored = replace(failed("2026-06-01"), score=Decimal(45))
    assert kly_wa.rate([scored, *known], "medium", AS_OF, params()).tier == "UNRATED"


def test_it_only_holds_while_it_would_count():
    old = failed("2025-06-01")
    newer = [ins("2026-01-01"), ins("2026-06-01")]
    assert kly_wa.rate([old, *newer], "medium", AS_OF, params()).tier == "A"  # newest 2
    assert kly_wa.rate([old, *newer], "high", AS_OF, params()).tier == "UNRATED"  # newest 4
    assert kly_wa.rate([failed("2024-11-18"), *newer], "high", AS_OF, params()).tier == "A"


def test_a_failed_one_without_points_counts_as_an_inspection():
    # Two inspections, so "not enough" would be wrong. One is still too few.
    history = [failed("2026-06-01"), ins("2026-01-01")]
    assert kly_wa.rate(history, "medium", AS_OF, params()).tier == "UNRATED"
    t = kly_wa.rate(history[:1], "medium", AS_OF, params())
    assert (t.tier, t.override_reason) == ("NEW", None)


def test_a_failed_one_without_points_on_the_same_day_holds_too():
    # The worse one counts that day, and we can't tell which one that is
    history = [failed("2026-06-01"), ins("2026-06-01", 10), ins("2026-01-01")]
    assert kly_wa.rate(history, "medium", AS_OF, params()).tier == "UNRATED"


def test_only_failed_routine_inspections_hold_it_back():
    known = [ins("2026-01-01"), ins("2025-06-01")]
    for other in (
        replace(failed("2026-06-01"), failed=False),
        replace(failed("2026-06-01"), type="follow_up"),
        ins("2026-06-01", 30),
    ):
        assert kly_wa.rate([other, *known], "medium", AS_OF, params()).tier in ("A", "B")


def test_a_recent_closure_is_a_d_even_without_points():
    history = [failed("2026-10-01", closed=True), ins("2026-01-01"), ins("2025-06-01")]
    t = kly_wa.rate(history, "medium", AS_OF, params())
    assert (t.tier, t.metric, t.override_reason) == ("D", None, "recent_closure")
    # 90 days later the closure no longer decides it, and the points are still missing
    later = kly_wa.rate(history, "medium", date(2027, 1, 15), params())
    assert (later.tier, later.override_reason) == ("UNRATED", "missing_points")


def worked_out(d: str, low: int, high: int | None = None, type="routine") -> Insp:
    """An inspection whose red points we worked out, since the county publishes none."""
    high = low if high is None else high
    bounds = {"red_low": Decimal(low), "red_high": Decimal(high)}
    return Insp(uuid4(), date.fromisoformat(d), type, None, None, False, **bounds)


def test_worked_out_points_count_like_published_ones():
    history = [worked_out("2026-06-01", 20), worked_out("2026-01-01", 0)]
    t = kly_wa.rate(history, "unknown", AS_OF, params())
    assert (t.tier, t.metric, t.override_reason) == ("B", Decimal("10.00"), None)
    assert t.used == [i.id for i in history]


@pytest.mark.parametrize(
    ("low", "high", "tier", "reason"),
    [
        (0, 10, "A", None),  # averages 0 or 5
        (5, 25, "UNRATED", "unclear_points"),  # 2.5 or 12.5
        (15, 30, "B", None),  # 7.5 or 15
        (30, 31, "UNRATED", "unclear_points"),  # 15 or 15.5
        (80, 100, "D", None),
    ],
)
def test_unclear_points_give_a_letter_only_when_it_is_sure(low, high, tier, reason):
    history = [worked_out("2026-06-01", low, high), worked_out("2026-01-01", 0)]
    t = kly_wa.rate(history, "unknown", AS_OF, params())
    # The average isn't known either way, so there's no number to show or compare
    assert (t.tier, t.metric, t.override_reason) == (tier, None, reason)


def test_unclear_points_that_no_longer_count_change_nothing():
    newer = [worked_out(f"2026-0{m}-01", 0) for m in (7, 6, 5)]
    t = kly_wa.rate([worked_out("2026-01-01", 5, 90), *newer], "unknown", AS_OF, params())
    assert (t.tier, t.metric) == ("A", Decimal("0.00"))


def test_unclear_points_are_still_an_inspection():
    one = worked_out("2026-01-01", 5, 90)
    t = kly_wa.rate([one], "unknown", AS_OF, params())
    assert (t.tier, t.override_reason) == ("NEW", None)
    # A follow-up's points never count
    after = worked_out("2026-02-01", 5, 90, type="follow_up")
    clean = [worked_out("2026-03-01", 0), worked_out("2026-04-01", 0)]
    assert kly_wa.rate([after, *clean], "unknown", AS_OF, params()).metric == 0


def test_no_trend_while_the_points_are_unclear():
    history = [worked_out(d, 0) for d in ("2024-12-01", "2025-06-01")]
    history.append(worked_out("2026-06-01", 5, 10))
    now = kly_wa.rate(history, "unknown", AS_OF, params())
    assert now.tier == "A" and now.metric is None
    assert kly_wa.trend(history, "unknown", now, AS_OF, params())[2] == "not_enough_data"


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


def test_no_trend_while_the_letter_is_held_back():
    history = [ins("2024-12-01"), ins("2025-06-01"), ins("2026-03-01"), failed("2026-09-01")]
    _, past, direction = _trend(history)
    assert past.tier == "A" and direction == "not_enough_data"


def test_trend_needs_a_rating_a_year_ago():
    _, past, direction = _trend([ins("2026-03-01"), ins("2026-09-01")])
    assert past.tier == "NEW" and direction == "not_enough_data"


# --- Idaho -----------------------------------------------------------------------


def id_params() -> kly_wa.Params:
    """The first version with the cuts migration on top, as the database has it."""

    def params(name: str, before: str) -> dict:
        sql = (MIGRATIONS / name).read_text()
        start = sql.index("'{", sql.index(before)) + 1
        return json.loads(sql[start : sql.index("}'::jsonb", start) + 1])

    first = params("20261231050000_kly_id_v1.sql", "insert into rating_method")
    return kly_wa.Params.from_json(
        first | params("20261231070000_kly_id_v1_cuts.sql", "params = params")
    )


def idaho(d: str, rf, type="routine", ours=False) -> Insp:
    day, rf = date.fromisoformat(d), Decimal(rf)
    if ours:  # counted from the report by us
        return Insp(uuid4(), day, type, None, None, False, red_low=rf, red_high=rf)
    return Insp(uuid4(), day, type, rf, rf, False)


@pytest.mark.parametrize("ours", [False, True])
@pytest.mark.parametrize(
    ("scores", "tier", "metric"),
    [
        ([0, 1], "A", "0.50"),
        ([1, 1], "B", "1.00"),
        ([1, 2], "B", "1.50"),
        ([2, 2], "C", "2.00"),
        ([3, 4], "C", "3.50"),
        ([4, 4], "D", "4.00"),
    ],
)
def test_idaho_thresholds(scores, tier, metric, ours):
    history = [idaho(f"2026-0{i + 1}-01", rf, ours=ours) for i, rf in enumerate(scores)]
    t = kly_id.rate(history, "unknown", AS_OF, id_params())
    assert (t.tier, t.metric) == (tier, Decimal(metric))


def test_idaho_cuts_are_washingtons_in_violations():
    cuts = {t: Decimal(str(c)) * kly_id.RED_POINTS for t, c in id_params().tier_max_metric.items()}
    assert cuts == {"A": 5, "B": 15, "C": 35}


def test_idaho_looks_back_three_years_at_the_newest_three():
    history = [idaho(f"{y}-01-01", rf) for y, rf in ((2024, 1), (2025, 0), (2026, 0))]
    t = kly_id.rate([*history, idaho("2023-12-01", 9)], "unknown", AS_OF, id_params())
    assert (t.tier, t.metric, len(t.used)) == ("A", Decimal("0.33"), 3)
    two = [idaho("2024-01-01", 0), idaho("2026-01-01", 0)]  # NEW under a 24 month window
    assert kly_id.rate(two, "unknown", AS_OF, id_params()).tier == "A"


def test_idaho_never_guesses_a_missing_score():
    empty = replace(idaho("2026-06-01", 0), score=None, red_points=None)
    t = kly_id.rate([empty, idaho("2026-01-01", 0)], "unknown", AS_OF, id_params())
    assert (t.tier, t.metric) == ("NEW", None)


def test_idaho_follow_ups_only_cap_after_a_bad_inspection():
    again = [idaho(d, 0, type="follow_up") for d in ("2026-10-15", "2026-10-25")]
    clean = [idaho("2025-10-10", 0), idaho("2024-10-10", 0)]
    small = kly_id.rate([idaho("2026-10-10", 3), *clean, *again], "unknown", AS_OF, id_params())
    assert (small.tier, small.override_reason) == ("B", None)
    big = kly_id.rate([idaho("2026-10-10", 4), *clean, *again], "unknown", AS_OF, id_params())
    assert (big.tier, big.metric, big.override_reason) == ("C", Decimal("1.33"), "repeat_followups")


def test_idaho_trend_needs_half_a_violation_of_change():
    p = id_params()
    better = [idaho("2026-10-01", 0), idaho("2025-10-01", 2), idaho("2024-10-01", 2)]
    now = kly_id.rate(better, "unknown", AS_OF, p)
    assert kly_id.trend(better, "unknown", now, AS_OF, p)[2] == "improving"
    same = [idaho("2026-10-01", 1), idaho("2025-10-01", 1), idaho("2024-10-01", 2)]
    now = kly_id.rate(same, "unknown", AS_OF, p)
    assert kly_id.trend(same, "unknown", now, AS_OF, p)[2] == "steady"
