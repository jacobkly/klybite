"""King County adapter, against the recorded fixtures."""

import json
from decimal import Decimal
from pathlib import Path

import pytest

from klybite.ingest.king import adapter
from klybite.ingest.text import display_name, normalize_name

FIXTURES = Path(__file__).parent / "fixtures" / "king"
CASES = [
    "normal",
    "zero_violation",
    "closure",
    "return_inspection",
    "mobile_food_unit",
    "null_risk",
]


def load(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def one(name: str):
    [e] = adapter.parse(load(name))
    return e


@pytest.mark.parametrize("name", CASES)
def test_record_ids_are_unique_and_stable(name):
    rows = load(name)
    ids = adapter.record_ids(rows)
    assert len(set(ids)) == len(ids)
    assert adapter.record_ids(list(rows)) == ids
    # A grade change on the business doesn't change the row ids
    regraded = [{**r, "grade": "Okay"} for r in rows]
    assert adapter.record_ids(regraded) == ids


def test_duplicate_violation_rows_get_separate_ids():
    row = load("closure")[0]
    a, b = adapter.record_ids([row, dict(row)])
    assert a.endswith(":0") and b.endswith(":1")
    assert a.rsplit(":", 1)[0] == b.rsplit(":", 1)[0]


def test_normal_business_fields():
    e = one("normal")
    assert e.source_business_id == "PFE-PR-3126716"
    assert e.establishment_type == "restaurant"
    assert e.native_type == "General Food Services"
    assert e.risk_level == "high" and e.native_risk_category == "3"
    assert e.published_rating == "Good"
    assert e.region == "WA" and e.country_code == "US"
    assert e.native_attributes == {"seating_range": "0-12", "parcel_number": "1176001286"}
    assert len(e.inspections) == 8
    dates = [i.inspection_date for i in e.inspections]
    assert dates == sorted(dates)


def test_inspection_sums_and_codes():
    e = one("closure")
    i = next(i for i in e.inspections if i.source_inspection_id == "PFE-DARL1OPPK")
    assert i.score == Decimal("13.00")
    assert (i.red_points, i.blue_points) == (5, 8)
    assert [v.native_code for v in i.violations] == ["1400", "3400", "3700"]
    assert [v.severity for v in i.violations] == ["critical", "non_critical", "non_critical"]
    # Original text is kept exactly, code prefix and all
    assert i.violations[0].original_text.startswith("1400 - Raw meats")


def test_closure_marks_the_inspection_closed():
    e = one("closure")
    last = e.inspections[-1]
    assert last.closed_business is True
    assert last.native_result == "Unsatisfactory"
    assert last.result_normalized == "closed"
    assert not any(i.closed_business for i in e.inspections[:-1])


def test_return_and_complete_inspections():
    e = one("return_inspection")
    follow = [i for i in e.inspections if i.inspection_type == "follow_up"]
    assert len(follow) == 3
    assert {i.native_inspection_type for i in follow} == {"Return Inspection"}
    done = [i for i in follow if i.native_result == "Complete"]
    assert {i.result_normalized for i in done} == {"not_applicable"}


def test_zero_violation_inspection_has_no_violations():
    e = one("zero_violation")
    first = e.inspections[0]
    assert first.violations == ()
    assert first.red_points == 0 and first.result_normalized == "pass"
    assert len(first.record_ids) == 1


def test_mobile_unit_and_null_risk():
    m = one("mobile_food_unit")
    assert m.establishment_type == "food_truck" and m.risk_level == "medium"
    assert m.native_attributes["program_identifier"].startswith("MEDITERRANEAN MIX")
    n = one("null_risk")
    assert n.risk_level == "unknown" and n.native_risk_category is None


def test_every_row_lands_in_exactly_one_inspection():
    for name in CASES:
        rows = load(name)
        ids = adapter.record_ids(rows)
        [e] = adapter.parse(rows, ids)
        got = [rid for i in e.inspections for rid in i.record_ids]
        assert sorted(got) == sorted(ids)


@pytest.mark.parametrize(
    ("desc", "code"),
    [
        ("2120 - Proper cold holding temperatures", "2120"),
        ("0100 - Food Worker Cards current", "0100"),
        ("1400 -Raw meats", "1400"),
        ("No code here", None),
        (None, None),
    ],
)
def test_violation_code(desc, code):
    assert adapter.violation_code(desc) == code


@pytest.mark.parametrize(
    ("raw", "shown"),
    [
        ("SCOOTER'S BURGERS", "Scooter's Burgers"),
        ("7-ELEVEN STORE #2360-14360A", "7-Eleven Store #2360-14360A"),
        ("OLD FIFTH AVE LLC", "Old Fifth Ave LLC"),
        ("MCDONALD'S", "McDonald's"),
        ("PHO, THE", "The Pho"),
        ("Already Mixed Case", "Already Mixed Case"),
        ("BAR OF THE NORTH", "Bar of the North"),
        ("DICK'S DRIVE IN", "Dick's Drive In"),
        # No vowels: initials, unless it's a common short form
        ("DQ TWIN LAKES", "DQ Twin Lakes"),
        ("BB'S TERIYAKI GRILL", "BB's Teriyaki Grill"),
        ("CVS/PHARMACY #10285", "CVS/Pharmacy #10285"),
        ("CENTRAL CATERING KITCHEN (CCK)", "Central Catering Kitchen (CCK)"),
        ("PHO TQ RESTAURANT", "Pho TQ Restaurant"),
        ("MR GYROS", "Mr Gyros"),
        ("MT. BAKER MIDDLE SCHOOL", "Mt. Baker Middle School"),
        ("ST. JOHN'S BAR & EATERY", "St. John's Bar & Eatery"),
        ("KENTLAKE SR HS", "Kentlake Sr HS"),
        ("MARTIN LUTHER KING JR. ELEMENTARY", "Martin Luther King Jr. Elementary"),
        ("ROCKY MTN CHOCOLATE FACTORY", "Rocky Mtn Chocolate Factory"),
        ("MC GILVRA'S BAR", "Mc Gilvra's Bar"),
        ("L&L HAWAIIAN BBQ", "L&L Hawaiian BBQ"),
        ("SIZZLE&CRUNCH TUKWILA", "Sizzle&Crunch Tukwila"),
        ("ARCO AM/PM #7155", "Arco AM/PM #7155"),
        ("FIL-AM FOOD", "Fil-Am Food"),
        ("IVAR'S INC.", "Ivar's Inc."),
        ("CABERNET, LLC.", "Cabernet, LLC."),
        ("SKY GYM CAFE", "Sky Gym Cafe"),
        ("Dq Twin Lakes", "Dq Twin Lakes"),
        ("12TH AVE CAFE", "12th Ave Cafe"),
        ("CHEVRON BASE-2ND FLOOR", "Chevron Base-2nd Floor"),
        ("THE COFFEE POT SEATTLE - KC1176", "The Coffee Pot Seattle - KC1176"),
        ("SHAWN O'DONNELL'S", "Shawn O'Donnell's"),
        ("CAFFE D'ARTE", "Caffe D'Arte"),
        ("PAPA JOHN'S", "Papa John's"),
    ],
)
def test_display_name(raw, shown):
    assert display_name(raw) == shown


def test_normalize_name():
    assert normalize_name("Ben & Jerry's #12") == "ben and jerrys 12"
