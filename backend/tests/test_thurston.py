"""Thurston County's look-up page, read from a saved copy. No network.

fixtures/thurston/page.html has 19 tables from the real page of Dec 28, 2026, with the markup
as it was and the inspectors' notes replaced. The pull needs at least 40 inspections, so tests
add made-up places to it.
"""

from datetime import date
from html import escape
from pathlib import Path

import httpx
import pytest

from klybite.ingest.polite import USER_AGENT, PoliteClient
from klybite.ingest.thurston import adapter, matches
from klybite.ingest.thurston.matches import Matches
from klybite.ingest.thurston.page import COLUMNS, PageChanged, tables
from klybite.ingest.thurston.place import read, similar

FIXTURE = (Path(__file__).parent / "fixtures" / "thurston" / "page.html").read_text("utf-8")
TODAY = date(2026, 12, 28)
NOTE = "Made up note about a clean counter"
FILLERS = 40
IN_FIXTURE = 19  # inspections with a date


def table(heading, *rows, columns=COLUMNS) -> str:
    def line(cells):
        return "<tr>" + "".join(f"<td>{escape(c)}</td>" for c in cells) + "</tr>"

    return f"<p>{escape(heading)}</p><table>{line(columns)}{''.join(map(line, rows))}</table>"


def row(day="12/20/26", red="0", blue="0", total="0", text="", permit="Food Service Establishment"):
    return (permit, day, red, blue, total, text, NOTE)


def fillers(n=FILLERS, day="12/20/26") -> str:
    return "".join(
        table(f"Made Up Cafe {i} - {i} Main St, Yelm", row(day)) for i in range(1, n + 1)
    )


def one(*rows, heading="Test Diner - 500 Test Ave, Lacey"):
    """What comes out for a single place."""
    pull = adapter.parse(fillers() + table(heading, *rows), TODAY, Matches())
    return next((e for e in pull.staged if e.name == "Test Diner"), None), pull.quality


def inspection(**kw):
    place, quality = one(row(**kw))
    return place.inspections[0], quality


# --- the page -------------------------------------------------------------------------


def test_reads_every_table_through_the_word_processor_markup():
    found = tables(FIXTURE)
    assert len(found) == 19 and all(tuple(t.rows[0]) == COLUMNS for t in found)
    assert found[0].heading[-1] == "Costco #64 Grocery-5500 Littlerock Rd, Tumwater"
    assert found[0].rows[1][:5] == ["Food Service Establishment", "12/22/26", "5", "0", "5"]


def test_the_saved_page():
    pull = adapter.parse(FIXTURE + fillers(), TODAY, Matches())
    q = pull.quality.as_dict()
    assert q["rows_skipped"] == {"no usable date": 2}
    assert q["undated"] == [
        "Costco#64 Bakery-5500 Littlerock Rd, Tumwater",
        "Bistro of Pattaya - 8604 Martin Way E #F",
    ]
    assert q["points_blank"] == 3 and q["points_unexplained"] == 1  # Lucky's
    assert q["unknown_values"] == {}
    assert sum(len(e.inspections) for e in pull.staged) == IN_FIXTURE + FILLERS
    counters = {e.source_business_id for e in pull.staged if e.name == "Haggen"}
    assert counters == {
        "haggen|1313|cooper point rd sw||bakery",
        "haggen|1313|cooper point rd sw||deli",
        "haggen|1313|cooper point rd sw||orient express",
    }


def test_notes_only_go_in_the_raw_copy():
    pull = adapter.parse(FIXTURE + fillers(), TODAY, Matches())
    assert NOTE in str(pull.raw_records)
    assert "Made up note" not in str(pull.staged) + str(pull.quality)


# --- a pull that has to stop ----------------------------------------------------------


@pytest.mark.parametrize(
    "columns",
    [
        ("Permit Type", "Inspection Date", "Blue Points", "Red Points", *COLUMNS[4:]),
        COLUMNS[:6],
        ("Permit", *COLUMNS[1:]),
        (*COLUMNS, "Grade"),
    ],
)
def test_changed_columns_stop_it(columns):
    with pytest.raises(PageChanged, match="columns"):
        adapter.parse(fillers() + table("X - 1 A St", row(), columns=columns), TODAY, Matches())


@pytest.mark.parametrize(
    ("html", "why"),
    [
        ("<html><p>Down for maintenance</p></html>", "no inspection tables"),
        ("", "no inspection tables"),
        (fillers(39), "only 39"),
        (fillers(40, "12/06/26"), "newest inspection is from 2026-12-06"),
        (fillers(40) + "".join(table("X - 1 A St", row("soon")) for _ in range(3)), "3 of 43"),
    ],
)
def test_a_page_we_cant_trust_stops_it(html, why):
    with pytest.raises(PageChanged, match=why) as e:
        adapter.parse(html, TODAY, Matches())
    assert NOTE not in str(e.value)


def test_the_limits_themselves_pass():
    assert len(adapter.parse(fillers(40, "12/07/26"), TODAY, Matches()).staged) == 40


def test_other_tables_on_the_page_are_ignored():
    other = table("How to read this", ("a", "b"), columns=("Permit", "Meaning"))
    assert len(adapter.parse(other + fillers(), TODAY, Matches()).staged) == FILLERS


# --- one record -----------------------------------------------------------------------


@pytest.mark.parametrize("day", ["", "12/22/826", "13/01/26", "12/29/26", "12/20/16", "Dec 20"])
def test_a_bad_date_skips_the_record(day):
    place, quality = one(row(day))
    assert place is None
    assert quality.skipped == {"no usable date": 1} and quality.unreadable == 1


@pytest.mark.parametrize(
    ("points", "unreadable"),
    [(("0", "8", "5"), 0), (("10", "10", "10"), 0), (("", "", ""), 1), (("5", "", "5"), 1)],
)
def test_points_that_dont_add_up_are_left_empty(points, unreadable):
    red, blue, total = points
    i, quality = inspection(red=red, blue=blue, total=total, text="#34 Wiping cloths")
    assert (i.red_points, i.blue_points, i.score) == (None, None, None)
    assert [(v.native_code, v.points) for v in i.violations] == [("34", None)]
    assert quality.points_blank == 1 and quality.unreadable == unreadable


def test_items_get_points_when_they_explain_both_numbers():
    i, quality = inspection(
        red="15", blue="5", total="20", text="#1 - PIC present #21: cold (5pts if 42) #21- x #34 y"
    )
    assert [(v.source_violation_id, v.points, v.severity) for v in i.violations] == [
        ("01", 5, "critical"),
        ("21", 5, "critical"),
        ("21-2", 5, "critical"),
        ("34", 5, "non_critical"),
    ]
    assert [v.original_text for v in i.violations] == ["PIC present", "cold (5pts if 42)", "x", "y"]
    assert quality.items_unexplained == 0


@pytest.mark.parametrize(
    ("red", "blue", "text"),
    [("10", "0", ""), ("0", "10", "#21 cold"), ("5", "0", "#99 what"), ("35", "0", "#21 cold")],
)
def test_points_the_items_dont_explain_stay_as_published(red, blue, text):
    i, quality = inspection(red=red, blue=blue, total=str(int(red) + int(blue)), text=text)
    assert (i.red_points, i.blue_points) == (int(red), int(blue))
    assert all(v.points is None for v in i.violations) and quality.items_unexplained == 1


def test_nothing_is_claimed_that_the_county_doesnt_publish():
    i, _ = inspection()
    assert i.inspection_type == "routine" and i.native_inspection_type is None
    assert i.native_result is None and i.result_normalized == "unknown"
    assert i.closed_business is None and i.score == 0


def test_a_record_typed_twice_counts_once_and_a_contradiction_not_at_all():
    place, quality = one(row(), row())
    assert len(place.inspections) == 1 and quality.skipped == {"repeated": 1}
    place, quality = one(row(), row(red="5", total="5", text="#1 x"))
    assert place is None and quality.skipped == {"two different ones on one day": 2}


def test_an_unknown_permit_type_is_reported():
    place, quality = one(row(permit="Moon Base"))
    assert place.establishment_type == "other" and place.native_type == "Moon Base"
    assert quality.unknown["permit_type"] == {"Moon Base": 1}


# --- places ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("heading", "key", "address", "city"),
    [
        (
            "Costco #64 Grocery-5500 Littlerock Rd, Tumwater",
            "costco 64|5500|littlerock rd||grocery", "5500 Littlerock Rd", "Tumwater",
        ),
        (
            "Miso – Asian Bistro – 4514 Lacey BLVD Unit B",
            "miso asian bistro|4514|lacey blvd|b|", "4514 Lacey BLVD Unit B", None,
        ),
        (
            "Ben Thanh Market- 7255 Martin Way E, Olympia, Meat",
            "ben thanh market|7255|martin way e||meat", "7255 Martin Way E", "Olympia",
        ),
        (
            "Lemongrass Café, The - 5801 Capitol Blvd SW",
            "lemongrass cafe|5801|capitol blvd sw||", "5801 Capitol Blvd SW", None,
        ),
        (
            "Arby’s #5801-532 Sleater-Kinney Rd, Lacey",
            "arbys 5801|532|sleater kinney rd||", "532 Sleater-Kinney Rd", "Lacey",
        ),
        (
            "Hot Babe Hot Sauce, Olympia Farmer’s Market, Olympia",
            "hot babe hot sauce||olympia farmers market||", None, "Olympia",
        ),
    ],
)  # fmt: skip
def test_headings(heading, key, address, city):
    p = read(heading)
    assert (p.key, p.address_line1, p.locality, p.postal_code) == (key, address, city, None)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("Pho - 1 Main Street SE Suite 2, Yelm", "PHO- 1 Main St SE #2"),
        ("Subway - 17100 State Route 507 SE", "Subway - 17100 STATE HWY 507 SE"),
        ("The Café – 1 Main St", "Cafe, The - 1 Main St, Lacey"),
        ("Bob’s - 1 Main St", "Bob's - 1 Main St."),
    ],
)
def test_the_same_place_typed_two_ways_has_one_key(a, b):
    assert read(a).key == read(b).key


def test_the_name_is_the_stores_and_the_counter_is_apart():
    p = read("Costco #64 Bakery-5500 Littlerock Rd, Tumwater")
    assert (p.name, p.counter) == ("Costco #64", "Bakery")
    assert read("Main Street Bakery - 1 Main St").counter is None
    assert read("") is None


def test_similar_names_at_one_address_are_listed_not_joined():
    keys = {
        read(h).key
        for h in (
            "Safura - 1 6th Ave", "Safuras - 1 6th Ave SE", "Safura - 2 6th Ave",
            "Thai Place - 1 6th Ave", "Costco Deli - 1 6th Ave", "Costco #64 Deli-9 A St",
            "Costco #64 Bakery-9 A St",
        )
    }  # fmt: skip
    pair = ("safuras|1|6th ave se||", "safura|1|6th ave||")
    assert similar(keys, keys) == [pair]
    assert similar(keys, set()) == []
    assert matches.unanswered(keys, keys, Matches()) == [list(pair)]
    assert matches.unanswered(keys, keys, Matches(same={pair[1]: pair[0]})) == []
    different = Matches(different=frozenset({frozenset(pair)}))
    assert matches.unanswered(keys, keys, different) == []


def test_the_answers_file(tmp_path):
    matches.read()  # the real one
    f = tmp_path / "m.toml"
    a, b, c = "a|1|x st||", "b|1|x st||", "c|1|x st||"
    f.write_text(
        f'[[same]]\nkeep = "{a}"\nalso = ["{b}"]\n[[different]]\nkeys = ["{a}", "{c}"]\n', "utf-8"
    )
    m = matches.read(f)
    assert m.key(b) == a and m.key(c) == c and m.different == {frozenset({a, c})}


@pytest.mark.parametrize(
    "text",
    [
        '[[same]]\nkeep = "a"\nalso = ["b|1|x||"]',
        '[[same]]\nkeep = "a|1|x||"\nalso = ["b|1|x||", "b|1|x||"]',
        '[[same]]\nkeep = "a|1|x||"\nalso = ["b|1|x||"]\n'
        '[[same]]\nkeep = "b|1|x||"\nalso = ["c|1|x||"]',
    ],
)
def test_a_wrong_answers_file_says_so(tmp_path, text):
    f = tmp_path / "m.toml"
    f.write_text(text, "utf-8")
    with pytest.raises(ValueError, match="m.toml"):
        matches.read(f)


# --- the request ----------------------------------------------------------------------


def test_get_text_says_who_we_are_and_retries_a_broken_server():
    seen = []

    def handle(request):
        seen.append(request.headers["User-Agent"])
        return httpx.Response(503 if len(seen) == 1 else 200, text="<p>hi</p>")

    client = PoliteClient(
        client=httpx.Client(transport=httpx.MockTransport(handle)), sleep=lambda s: None
    )
    assert client.get_text("https://example.test/") == "<p>hi</p>"
    assert seen == [USER_AGENT] * 2


def test_dates_come_in_both_lengths():
    assert inspection(day="9/3/2026")[0].inspection_date == date(2026, 9, 3)
    assert inspection(day="09/03/26")[0].inspection_date == date(2026, 9, 3)
