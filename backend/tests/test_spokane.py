"""Spokane County's yearly report: reading its places, inspections and violations.

The reports here are drawn by the tests, laid out like the real one. Every place is made up."""

import base64
from datetime import date
from decimal import Decimal

import httpx
import pytest
from test_pierce import draw

from klybite.ingest import pdf, places
from klybite.ingest.polite import PoliteClient
from klybite.ingest.small import SourceShapeChanged
from klybite.ingest.spokane import REPORT_URL, adapter

TODAY = date(2026, 12, 31)
ROUTINE = "ROUTINE INSPECTION"
HANDS = "06 Adequate handwashing facilities"
HOT = "17 Proper hot holding temperatures (5 pts. if 130 degrees F to 134 degrees F)"
COLD = "21 Proper cold holding temperatures (5pts. if 42 degrees F to 45 degrees F)"
LABELS = "31 Food properly labeled; proper date marking"
ROWS = 50  # lines on a page


def visit(day="07/14/2025", kind=ROUTINE, *violations):
    return [(71, f"Inspection Date: {day} {kind}"), (76, "Violations")] + [
        (80.4, v) for v in violations
    ]


def place(name="Made Up Cafe", address="123 W Main AVE", *visits):
    return [(71, name, address), *(ln for v in visits or [visit()] for ln in v)]


def report(*found, title="Food Inspection Violations", address_x=311.3) -> str:
    """The answer `fetch` gives for a report with these places."""
    rows = [ln for p in found for ln in p]
    pages = []
    for start in range(0, max(len(rows), 1), ROWS):
        page = [(72, 130, False, "Facility"), (address_x + 1, 130, False, "Address")]
        if not start:
            page[:0] = [
                (197, 40, False, title),
                (208, 59, False, "12/31/2024 to 1/15/2026"),
                (198, 86, False, "Inspection reports are listed in alphabetical order."),
            ]
        for i, (x, text, *address) in enumerate(rows[start : start + ROWS]):
            page.append((x, 142 + 12 * i, False, text))
            page += [(address_x, 142 + 12 * i, False, a) for a in address]
        pages.append([*page, (424, 760, False, "Report Date: 1/21/2026")])
    return base64.b64encode(draw(*pages)).decode()


@pytest.fixture(autouse=True)
def small_reports(monkeypatch):
    monkeypatch.setattr(adapter, "MIN_PLACES", 1)


def parse(*found, as_of=TODAY, **kw):
    return adapter.parse(report(*found, **kw), as_of)


def one(*visits, name="Made Up Cafe", address="123 W Main AVE"):
    (e,) = parse(place(name, address, *visits)).staged
    return e


class FakeSite:
    def __init__(self, answer="", status=200):
        self.answer, self.status, self.calls = answer, status, []
        self.client = PoliteClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)),
            delay=0,
            sleep=lambda s: None,
        )

    def handle(self, request):
        self.calls.append(request)
        return httpx.Response(self.status, content=base64.b64decode(self.answer))


def test_a_place_and_its_inspections():
    e = one(visit("11/19/2025", "1ST RE-INSPECTION"), visit("10/02/2025", ROUTINE, HANDS, LABELS))
    assert (e.source_business_id, e.name) == ("made up cafe|123|main||", "Made Up Cafe")
    assert (e.address_line1, e.locality, e.region) == ("123 W Main AVE", None, "WA")
    assert (e.establishment_type, e.risk_level, e.published_rating) == (
        "restaurant",
        "unknown",
        None,
    )
    first, second = e.inspections
    assert first.source_inspection_id == "made up cafe|123|main|||2025-10-02"
    assert (first.inspection_type, first.native_inspection_type) == ("routine", ROUTINE)
    assert (second.inspection_type, second.violations) == ("follow_up", ())
    hands, labels = first.violations
    assert (hands.native_code, hands.original_text) == ("06", HANDS[3:])
    assert (hands.severity, hands.points) == ("critical", 10)
    assert (labels.severity, labels.points) == ("non_critical", 5)


def test_points_are_ours_and_never_shown_as_the_countys():
    (i,) = one(visit("10/02/2025", ROUTINE, HANDS, LABELS)).inspections
    assert (i.score, i.score_direction, i.red_points, i.blue_points) == (None,) * 4
    assert (i.native_result, i.result_normalized, i.closed_business) == (None, "unknown", None)
    assert (i.red_points_low, i.red_points_high) == (10, 10)
    (clean,) = one(visit()).inspections
    assert (clean.red_points_low, clean.red_points_high) == (0, 0)


@pytest.mark.parametrize(
    ("violations", "low", "high"),
    [((HOT,), 5, 25), ((COLD,), 5, 10), ((HOT, COLD, HANDS), 20, 45), ((COLD, COLD), 5, 10)],
)
def test_items_worth_two_amounts(violations, low, high):
    (i,) = one(visit("10/02/2025", ROUTINE, *violations)).inspections
    assert (i.red_points_low, i.red_points_high) == (Decimal(low), Decimal(high))
    assert all(v.points is None for v in i.violations if v.native_code in ("17", "21"))


def test_an_item_the_form_does_not_have_leaves_no_points():
    pull = parse(place("Made Up Cafe", "123 W Main AVE", visit("10/02/2025", ROUTINE, "77 New")))
    (i,) = pull.staged[0].inspections
    assert (i.red_points_low, i.red_points_high) == (None, None)
    assert pull.quality["unknown_values"] == {"violation": {"77 New": 1}}


def test_one_place_with_two_headings():
    pull = parse(
        place("MADE UP CAFE", "123 W MAIN ST", visit("03/01/2025"), visit("05/01/2025")),
        place("Made Up Cafe", "123 W Main AVE #4", visit("03/01/2025"), visit("08/01/2025")),
    )
    (e,) = pull.staged
    assert (e.name, e.address_line1) == ("Made Up Cafe", "123 W Main AVE #4")  # the newest
    assert [str(i.inspection_date) for i in e.inspections] == [
        "2025-03-01",
        "2025-05-01",
        "2025-08-01",
    ]
    assert pull.quality["rows_skipped"] == {"repeated": 1}


def test_two_inspections_on_one_day_keep_their_ids():
    visits = [visit("03/01/2025", "SITE VISIT"), visit("03/01/2025", ROUTINE, HANDS)]
    for order in (visits, visits[::-1]):
        ids = {i.source_inspection_id[-12:]: i.inspection_type for i in one(*order).inspections}
        assert ids == {"||2025-03-01": "routine", "2025-03-01|2": "other"}


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("2ND RE-INSPECTION", "follow_up"),
        ("FOLLOW-UP INSPECTION", "follow_up"),
        ("PRE OPERATIONAL", "pre_opening"),
        ("EDUCATIONAL VISIT", "consultation"),
        ("SITE VISIT", "other"),
        ("SOMETHING NEW", "other"),
    ],
)
def test_types(kind, expected):
    pull = parse(place("Made Up Cafe", "123 W Main AVE", visit("03/01/2025", kind)))
    assert pull.staged[0].inspections[0].inspection_type == expected
    assert ("inspection_type" in pull.quality["unknown_values"]) == (kind == "SOMETHING NEW")


@pytest.mark.parametrize("name", ["Made Up Food Truck", "MADE UP ICE CREAM TRUCK"])
def test_the_street_of_a_truck_is_left_out(name):
    e = one(name=name)
    assert (e.establishment_type, e.address_line1) == ("food_truck", None)


def test_a_long_name_does_not_swallow_the_address():
    name = "The Extremely Long And Entirely Made Up Restaurant Name 24 LLC"
    e = one(name=name, address="123 W Main AVE")
    assert (e.name, e.address_line1) == (name, "123 W Main AVE")


def test_dates_that_make_no_sense_are_skipped():
    pull = parse(
        place("Made Up Cafe", "123 W Main AVE", *(visit(f"01/{d:02}/2025") for d in range(1, 31))),
        place("Tomorrow Cafe", "5 W Main AVE", visit("01/01/2027")),
    )
    assert [e.name for e in pull.staged] == ["Made Up Cafe"]
    assert pull.quality["rows_skipped"] == {"no usable date": 1}


@pytest.mark.parametrize(
    ("change", "why"),
    [
        ({"title": "Pool Inspections"}, "isn't the food inspection report"),
        ({"address_x": 350}, "column moved"),
        ({"address_x": 280}, "column moved"),
    ],
)
def test_another_layout_is_refused(change, why):
    with pytest.raises(SourceShapeChanged, match=why):
        parse(place(), **change)


def test_lines_we_do_not_know():
    clean = [visit(f"01/{d:02}/2025") for d in range(1, 29)]
    pull = parse(*(place(f"Cafe {n}", "1 W Main AVE", *clean) for n in range(3)), [(90, "Hello")])
    assert pull.quality["unknown_values"] == {"line": {"Hello": 1}}
    with pytest.raises(SourceShapeChanged, match="don't know"):
        parse(place(), [(90, "Hello")])


def test_a_file_that_is_not_the_report(monkeypatch):
    with pytest.raises(SourceShapeChanged, match="not a PDF"):
        adapter.parse(base64.b64encode(b"<html>We moved</html>").decode(), TODAY)
    monkeypatch.setattr(adapter, "MIN_PLACES", 1000)
    with pytest.raises(SourceShapeChanged, match="only 1 places"):
        parse(place())


def test_fetch_asks_for_one_file():
    site = FakeSite(report(place()))
    assert adapter.parse(adapter.fetch(site.client), TODAY).staged
    assert [str(r.url) for r in site.calls] == [REPORT_URL]


# --- the shared helpers ---------------------------------------------------------------


def test_cut_splits_a_line_at_a_column():
    (ln,) = pdf.lines(draw([(71, 60, False, "Made Up Cafe"), (311, 60, False, "5 W Main AVE")]))
    assert ln.cut(311) == ("Made Up Cafe", "5 W Main AVE")
    assert ln.cut(0) == ("", ln.text)
    assert ln.cut(600) == (ln.text, "")


def test_a_longer_report_needs_a_higher_limit():
    data = draw(*[[(71, 60, False, "Hi")]] * (pdf.MAX_PAGES + 1))
    assert len(pdf.lines(data, pages=100)) == pdf.MAX_PAGES + 1
    with pytest.raises(pdf.Unreadable, match="too many pages"):
        pdf.lines(data)


@pytest.mark.parametrize(
    "address",
    ["1218 6TH ST S", "1218 S 6TH STREET", "1218 S. Sixth St., #4", "1218 S 6th Ave Suite B"],
)
def test_one_address_typed_several_ways_is_one_key(address):
    assert places.key("The Tacos El Rey LLC", address) == "tacos el rey|1218|6th||"
