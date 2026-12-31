"""Whitman County's page: reading its places, scores, violations and notes.

Every place and note here is made up."""

from datetime import date
from decimal import Decimal

import httpx
import pytest

from klybite.ingest.polite import PoliteClient
from klybite.ingest.small import SourceShapeChanged
from klybite.ingest.whitman import adapter

TODAY = date(2026, 12, 28)
ROUTINE = "Routine Inspection"
HANDS = ("red", "6 — 10 points — Adequate handwashing facilities")
SURFACES = ("blue", "42 — 5 points — Food-contact surfaces maintained, cleaned, sanitized")


def row(
    day="11/20/2026", kind=ROUTINE, total="0", red="0", blue="0", violations=(), notes="", td=""
):
    def score(name, look, n):
        label = f'<span class="mobile-only">{name} Inspection Score:</span>'
        return f'<td><span class="{look}">{label}\n {n}</span></td>'

    marks = "".join(f'<span class="{c}">\n {t} </span>' for c, t in violations)
    return (
        f"<tr><td>{day}</td><td>{kind}</td>{score('Total', '', total)}"
        f"{score('High Risk', 'red', red)}{score('Low Risk', 'blue', blue)}"
        f"<td>{marks}</td><td><span>{notes}</span></td>{td}</tr>"
    )


def place(pid="1", *rows, name="Made Up Cafe", where="Pullman,\n WA", kind="Food Establishment"):
    return (
        f'<article class="establishment"><button data-entry="{pid}">'
        f'<p class="h5"><strong>{name}</strong></p><p class="sm">{where}</p>'
        + (f'<p class="xs">{kind}</p>' if kind else "")
        + "</button><table><thead><tr><th>Date</th></tr></thead>"
        f"<tbody>{''.join(rows)}</tbody></table></article>"
    )


def fillers(n=120):
    return [place(f"9{i:03}", row(), name=f"Filler {i}") for i in range(n)]


def page(*places):
    printable = "<table><tbody><tr><th>Made Up Cafe</th><td>11/20/2026</td></tr></tbody></table>"
    return f"<html><body>{''.join(places)}<div>{printable}</div></body></html>"


def parse(*places, as_of=TODAY):
    return adapter.parse(page(*places, *fillers()), as_of)


def one(*rows, **kw):
    return next(e for e in parse(place("1", *rows, **kw)).staged if e.source_business_id == "1")


class FakeSite:
    def __init__(self, html="", status=200):
        self.html, self.status, self.calls = html, status, []
        self.client = PoliteClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)), sleep=lambda s: None
        )

    def handle(self, request):
        self.calls.append(request)
        return httpx.Response(self.status, text=self.html)


def test_an_inspection_is_read_as_published():
    p = one(row(total="15", red="10", blue="5", violations=[HANDS, SURFACES]))
    assert (p.name, p.locality, p.address_line1) == ("Made Up Cafe", "Pullman", None)
    i = p.inspections[0]
    assert (i.source_inspection_id, i.inspection_type) == ("1|2026-11-20", "routine")
    assert (i.score, i.red_points, i.blue_points) == (15, 10, 5)
    assert [(v.native_code, v.points, v.severity, v.original_text) for v in i.violations] == [
        ("06", 10, "critical", "Adequate handwashing facilities"),
        ("42", 5, "non_critical", "Food-contact surfaces maintained, cleaned, sanitized"),
    ]


def test_the_copy_for_printing_is_skipped():
    pull = parse(place("1", row()))
    assert len(pull.raw_records) == 121


@pytest.mark.parametrize(
    "total, red, blue, expected",
    [
        ("10", "10", "", (10, 10, 0)),
        ("5", "", "5", (5, 0, 5)),
        ("0", "", "", (0, 0, 0)),
        ("15", "10", "", (15, 10, None)),  # 5 points are missing, so blue isn't 0
        ("15", "", "5", (15, None, 5)),
        ("", "", "", (None, None, None)),
    ],
)
def test_a_blank_score_is_zero_only_when_the_other_is_the_total(total, red, blue, expected):
    i = one(row(total=total, red=red, blue=blue)).inspections[0]
    assert (i.score, i.red_points, i.blue_points) == expected


def test_the_published_scores_win_over_the_violations():
    pull = parse(place("1", row(total="25", red="25", violations=[HANDS])))
    i = next(e for e in pull.staged if e.source_business_id == "1").inspections[0]
    assert i.score == i.red_points == Decimal(25) and pull.quality["totals_disagree"] == 1


def test_a_violation_without_points_or_a_number_still_loads():
    marks = [("red", "6 — Adequate handwashing facilities"), ("blue", "Something else"), HANDS]
    pull = parse(place("1", row(violations=marks)))
    i = next(e for e in pull.staged if e.source_business_id == "1").inspections[0]
    assert [(v.source_violation_id, v.points) for v in i.violations] == [
        ("06", None), ("other", None), ("06-2", 10)
    ]  # fmt: skip
    assert i.violations[1].severity == "non_critical"
    assert pull.quality["unknown_values"]["violation"] == {"Something else": 1}


@pytest.mark.parametrize(
    "notes, native, result, closed",
    [
        ("Made Up Person was there. This is a failed inspection.",
         "This is a failed inspection", "fail", None),
        ("Closed until required equipment repairs are made.",
         "Closed until required equipment repairs are made", "closed", True),
        ("Approved to open. Made Up Person was there.", "Approved to open", "pass", None),
        ("Placed on 3 week compliance schedule", "Placed on 3 week compliance schedule",
         "conditional", None),
        ("Made Up Person was there.", None, "unknown", None),
        ("", None, "unknown", None),
    ],
)  # fmt: skip
def test_only_fixed_sentences_leave_the_notes(notes, native, result, closed):
    i = one(row(notes=notes)).inspections[0]
    assert (i.native_result, i.result_normalized, i.closed_business) == (native, result, closed)


@pytest.mark.parametrize(
    "kind, expected",
    [
        ("First Re-Inspection", "follow_up"),
        ("Pre-Operational", "pre_opening"),
        ("Every 12 Months", "other"),
        ("Something New", "other"),
    ],
)
def test_types(kind, expected):
    assert one(row(kind=kind)).inspections[0].inspection_type == expected


def test_a_routine_inspection_keeps_the_days_id():
    again = row(kind="First Re-Inspection")
    for rows in ([row(), again], [again, row()], [row(), again, row()]):
        found = {i.source_inspection_id: i.inspection_type for i in one(*rows).inspections}
        assert found == {"1|2026-11-20": "routine", "1|2026-11-20|2": "follow_up"}


def test_streets_are_kept_but_not_for_trucks():
    where = "1 Made Up St, Pullman, WA 99163"
    cafe, truck = one(row(), where=where), one(row(), where=where, kind="Mobile Unit")
    assert (cafe.address_line1, cafe.postal_code) == ("1 Made Up St", "99163")
    assert (truck.address_line1, truck.postal_code, truck.locality) == (None, None, "Pullman")
    assert (cafe.establishment_type, truck.establishment_type) == ("restaurant", "food_truck")


@pytest.mark.parametrize(
    "html",
    [
        page(),
        page(*fillers(20)),
        page(*fillers(), place("9000", row())),  # an ID used twice
        page(*fillers(), place("", row())),
        page(*fillers(), place("1", row(td="<td></td>"))),
        page(*fillers(), place("1", row()).replace("High Risk", "Low Risk")),  # moved columns
        page(*(place(str(i), row(day="someday")) for i in range(120))),
    ],
)
def test_a_page_in_another_shape_is_refused(html):
    with pytest.raises(SourceShapeChanged):
        adapter.parse(html, TODAY)


def test_it_asks_for_one_page():
    site = FakeSite("hello")
    assert adapter.fetch(site.client) == "hello" and len(site.calls) == 1
