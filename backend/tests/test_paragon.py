"""Southeastern and Eastern Idaho's inspection sites: list, place pages, reports. No network.

The markup follows the real sites as of Dec 31, 2026. Every place is made up."""

import json
import re
from datetime import date, timedelta
from decimal import Decimal
from urllib.parse import unquote_plus

import httpx
import pytest

from klybite.ingest.paragon import IDAHO_FALLS, POCATELLO, adapter, crawl, page
from klybite.ingest.polite import USER_AGENT, PoliteClient

TODAY = date(2026, 12, 31)
CAFE, TRUCK, SCHOOL = ("A" * 32, "B" * 32, "C" * 32)
HOT = "3-501.16  TIME/TEMPERATURE CONTROL FOR SAFETY FOOD, HOT HOLDING  (A)"
FLOORS = "6-501.12 CLEANING, FREQUENCY AND RESTRICTIONS"


def visit(n, day, kind="Routine", rf="0", grp="0"):
    return {"id": f"{n:032X}", "day": day, "type": kind, "rf": rf, "grp": grp}


def violation(code="3-501.16(A)(1)", text=HOT, risk=True):
    return (code, text, "RISK FACTOR/INTERVENTION" if risk else "GOOD RETAIL PRACTICE")


def listing_page(places: dict, found: int | None = None) -> str:
    link = "/id/x/inspect.nsf/vw_InspectionsPubSumm-NT?OpenView&RestrictToCategory="
    rows = "".join(
        f"<TABLE WIDTH=100%><TR><TD WIDTH=35%><A HREF='{link}{pid}' TARGET=_self>{name}</A></TD>"
        f"<TD>&nbsp;</TD><TD WIDTH=60%><A HREF={link}{pid}>{address}</A></TD></TR></TABLE>"
        for pid, (name, address) in places.items()
    )
    found = len(places) if found is None else found
    return f"<h4>{found:,} documents found</h4><hr>{rows}"


def place_page(visits: list[dict]) -> str:
    def row(v):
        cells = (v["type"], v["day"], "1", v["rf"], v["grp"])
        inner = "".join(
            f"<DIV class='gt column{n}' onClick='show(\"pUNID={v['id']}\")'>{c}</DIV>"
            for n, c in enumerate(cells, 1)
        )
        return f"<DIV class='gt row' >{inner}</DIV>"

    return f"<DIV ID='vwTbl'><DIV class='gt row'><B>Type</B></DIV></DIV>{''.join(map(row, visits))}"


def report_page(kind="Deli - Independent", *violations, second_cell="<TD></TD>", said=None) -> str:
    """Idaho Falls leaves the `second_cell` out. `said` is the page's count of risk factors."""
    rows = "".join(
        f"<TR><TD ALIGN=center CLASS=bS>{code}</TD><TD CLASS=bS><TABLE><TR><TD COLSPAN=2>"
        f"<I>{text}</I></TD></TR><TR><TD COLSPAN=2>Jane Inspector saw this</TD></TR>"
        f"<TR><TD><B>{risk}</B></TD>{second_cell}</TR></TABLE></TD></TR>"
        for code, text, risk in violations
    )
    said = sum(risk.startswith("RISK") for _, _, risk in violations) if said is None else said
    header = "<TR><TD ALIGN=center CLASS=bS><B>Regulation Code</B></TD><TD CLASS=bS></TD></TR>"
    return (
        f"<TABLE><TR><TD>Establishment Type:</TD><TD>{kind}</TD></TR>"
        "<TR><TD>Phone No.:</TD><TD>(208) 555-0100</TD></TR>"
        f"<TR><TD>Inspection Date</TD><TD>26 July, 2026</TD></TR>"
        f"<TR><TD>Risk Factor/Intervention (RFI) Violations</TD><TD>{said}</TD></TR></TABLE>"
        f"{header}{rows}"
    )


class FakeSite:
    """`broken` are the IDs whose page isn't a page."""

    def __init__(self, status=200):
        self.places = {
            CAFE: ("MADE UP CAFE &amp; BAR", "12 N Main St, Pocatello 83201"),
            TRUCK: ("Taco Cart", "9 Home Ln, Chubbuck 83202"),
            SCHOOL: ("Invented Elementary", "1 School Rd, Arco 83213"),
        }
        self.visits = {
            CAFE: [
                visit(3, "09/14/2026", rf="2", grp="1"),
                visit(2, "09/10/2025", rf="0", grp="0"),
                visit(1, "09/02/2014", rf="1", grp="0"),
            ],
            TRUCK: [visit(5, "06/01/2026", rf="1"), visit(4, "05/01/2025")],
            SCHOOL: [
                visit(8, "11/02/2026", "VCR"),
                visit(7, "10/20/2026", "Follow-Up"),
                visit(6, "10/01/2026", rf="6", grp="3"),
            ],
        }
        self.reports = {
            f"{3:032X}": report_page(
                "Deli - Independent", violation(), violation("6-501.12", FLOORS, risk=False)
            ),
            f"{5:032X}": report_page("Mobile Food - Cart", violation()),
            f"{7:032X}": report_page("School - Elementary School"),
            f"{6:032X}": report_page("School - Elementary School", violation("_2-301.14__WHEN,")),
        }
        self.status, self.broken, self.calls = status, set(), []
        transport = httpx.MockTransport(self.handle)
        self.client = PoliteClient(client=httpx.Client(transport=transport), delay=0)

    def handle(self, request):
        assert request.headers["user-agent"] == USER_AGENT
        url = str(request.url)
        if self.status != 200:
            return httpx.Response(self.status)
        if "SearchEstabNT" in url:
            self.calls.append("list")
            return httpx.Response(200, text=self.search(unquote_plus(url)))
        kind, found = re.search(r"(RestrictToCategory|pUNID)=([0-9A-F]{32})", url).groups()
        self.calls.append(found)
        if found in self.broken:
            return httpx.Response(200, text="<html>Lotus Notes exception</html>")
        if kind == "pUNID":
            return httpx.Response(200, text=self.reports.get(found, report_page()))
        return httpx.Response(200, text=place_page(self.visits[found]))

    def search(self, url):
        return listing_page(self.places)


def pulled(site, tmp_path, today=TODAY):
    found = crawl.list_places(site.client, POCATELLO)
    return crawl.Crawl(site.client, POCATELLO, tmp_path, today).places(found)


@pytest.fixture
def staged(tmp_path):
    out, quality = adapter.parse(pulled(FakeSite(), tmp_path), POCATELLO, TODAY)
    return {e.source_business_id: e for e in out}, quality


# --- pages ----------------------------------------------------------------------------


@pytest.mark.parametrize("second_cell", ["<TD></TD>", "<TD><B>Corrected On Site</B></TD>", ""])
def test_every_violation_is_read_in_both_layouts(second_cell):
    found = page.report(
        report_page(
            "Deli",
            violation(),
            violation("6-501.12", FLOORS, risk=False),
            violation("3-302.11", "RAW AND READY"),
            second_cell=second_cell,
        )
    )
    assert [(v["code"], v["risk"]) for v in found["violations"]] == [
        ("3-501.16(A)(1)", True),
        ("6-501.12", False),
        ("3-302.11", True),
    ]
    assert found["violations"][2]["text"] == "RAW AND READY"


def test_a_report_with_fewer_violations_than_it_says_is_refused():
    with pytest.raises(page.PageChanged, match="'2' risk factors and 1"):
        page.report(report_page("Deli", violation(), said=2))
    with pytest.raises(page.PageChanged, match="laid out"):
        page.report(report_page("Deli", violation()).replace("<I>", "<EM>"))
    # Theirs is sometimes lower, when one item is listed twice
    assert (
        len(page.report(report_page("Deli", violation(), violation(), said=1))["violations"]) == 2
    )


def test_a_list_that_lost_rows_is_refused():
    with pytest.raises(page.PageChanged, match="4 places and 1"):
        page.listing(listing_page({CAFE: ("A", "B")}, found=4))
    with pytest.raises(page.PageChanged):
        page.listing("<html>down for maintenance</html>")


def test_notes_and_phone_numbers_are_never_kept():
    markup = report_page("Tavern", violation())
    assert "Jane" in markup and "555" in markup
    kept = json.dumps(page.report(markup))
    assert "Jane" not in kept and "555" not in kept and "HOT HOLDING" in kept


def test_a_page_laid_out_another_way_is_refused():
    with pytest.raises(page.PageChanged):
        page.inspections("<html></html>")
    with pytest.raises(page.PageChanged):
        page.inspections(
            "<DIV ID='vwTbl'></DIV><DIV class='gt row' ><DIV class='gt column1'>x</DIV></DIV>"
        )
    with pytest.raises(page.PageChanged):
        page.report("<html></html>")


# --- crawl ----------------------------------------------------------------------------


def test_a_full_search_is_split_in_two(monkeypatch):
    class Big(FakeSite):
        def search(self, url):
            self.urls = [*getattr(self, "urls", []), url]
            some = {f"{n:032X}": ("A", "B") for n in range(10)}
            if "NOT (idaho falls)" in url:
                return listing_page(dict(list(some.items())[6:]))
            if "AND (idaho falls)" in url:
                return listing_page(dict(list(some.items())[:6]))
            return listing_page(dict(list(some.items())[:8]))

    monkeypatch.setattr(crawl, "SEARCH_LIMIT", 8)
    site = Big()
    assert len(crawl.list_places(site.client, IDAHO_FALLS)) == 10 and len(site.urls) == 3
    with pytest.raises(page.PageChanged, match="no longer fits"):
        crawl.list_places(site.client, POCATELLO)


def test_a_stopped_pull_picks_up_where_it_left_off(tmp_path):
    site = FakeSite()
    pulled(site, tmp_path)
    (tmp_path / f"{TRUCK}.json").unlink()
    site.calls.clear()
    pulled(site, tmp_path)
    assert site.calls == ["list", TRUCK, f"{5:032X}", f"{4:032X}"]


def test_reports_are_fetched_once_and_old_or_paper_ones_never(tmp_path):
    site = FakeSite()
    pulled(site, tmp_path)
    assert f"{1:032X}" not in site.calls  # from 2014
    assert f"{8:032X}" not in site.calls  # a correction report
    site.calls.clear()
    pulled(site, tmp_path, TODAY + timedelta(days=30))
    # A quarter of the places, rounded up, and none of the reports again
    assert site.calls == ["list", CAFE]


def test_one_broken_page_waits_for_the_next_pull(tmp_path):
    site = FakeSite()
    site.broken = {TRUCK}
    assert set(pulled(site, tmp_path)) == {CAFE, SCHOOL}
    site.broken = set()
    assert set(pulled(site, tmp_path)) == {CAFE, SCHOOL, TRUCK}


def test_many_broken_pages_in_a_row_stop_the_pull(tmp_path):
    site = FakeSite()
    site.places = {f"{n:032X}": ("A", "B") for n in range(20, 40)}
    site.broken = set(site.places)
    with pytest.raises(page.PageChanged):
        pulled(site, tmp_path)
    assert len(site.calls) == 1 + crawl.MAX_IN_A_ROW


# --- staged records -------------------------------------------------------------------


def test_a_place(staged):
    places, quality = staged
    cafe = places[CAFE]
    assert cafe.name == "MADE UP CAFE & BAR"
    assert (cafe.address_line1, cafe.locality, cafe.region, cafe.postal_code) == (
        "12 N Main St", "Pocatello", "ID", "83201",
    )  # fmt: skip
    assert (cafe.establishment_type, cafe.native_type) == ("restaurant", "Deli - Independent")
    assert places[SCHOOL].establishment_type == "school_lunch"
    assert quality.as_dict() == {"unknown_values": {}, "places_without_type": 0}


def test_a_food_truck_has_no_street(staged):
    truck = staged[0][TRUCK]
    assert truck.establishment_type == "food_truck"
    assert truck.address_line1 is None and truck.locality == "Chubbuck"


def test_the_scores_are_the_departments_own(staged):
    newest = staged[0][CAFE].inspections[-1]
    assert newest.inspection_date == date(2026, 9, 14)
    assert (newest.score, newest.red_points, newest.blue_points) == (2, 2, 1)
    assert newest.score_direction == "lower_better"
    assert newest.native_result is None and newest.closed_business is None
    assert newest.red_points_low is None and newest.blue_points_worked_out is None
    # A violation's text is theirs too, spaces aside
    first, second = newest.violations
    assert (first.native_code, first.severity) == ("3-501.16", "critical")
    assert (second.native_code, second.severity) == ("6-501.12", "non_critical")
    assert first.original_text == " ".join(HOT.split())


def test_kinds_of_visits(staged):
    school = staged[0][SCHOOL]
    assert [i.inspection_type for i in school.inspections] == ["routine", "follow_up", "other"]


def test_a_code_with_extra_characters(staged):
    assert staged[0][SCHOOL].inspections[0].violations[0].native_code == "2-301.14"


def test_what_we_dont_know_is_counted():
    visits = [
        {"id": "1", "type": "Odd", "date": "2026-01-01", "violations": "", "score_rf": "n/a",
         "score_grp": ""},
        {"id": "2", "type": "Routine", "date": "2027-01-01", "violations": "", "score_rf": "1",
         "score_grp": "0"},
    ]  # fmt: skip
    place = {"name": "A", "address": "nowhere"}
    reports = {"1": {"place_type": "Zoo", "violations": []}}
    record = {"place": place, "inspections": visits, "reports": reports}
    (e,), quality = adapter.parse({CAFE: record}, POCATELLO, TODAY)
    unknown = quality.as_dict()["unknown_values"]
    assert set(unknown) == {"inspection_type", "score", "type", "address", "date"}
    (i,) = e.inspections  # the one from the future is left out
    assert (i.inspection_type, i.score, e.establishment_type) == ("other", None, "other")
    assert e.address_line1 is None and e.region is None


def test_raw_records_are_one_per_place_and_visit(tmp_path):
    records = dict(adapter.raw_records(pulled(FakeSite(), tmp_path)))
    assert len(records) == 3 + 8
    assert records[f"inspection:{3:032X}"]["report"]["place_type"] == "Deli - Independent"
    assert records[f"inspection:{1:032X}"]["report"] is None
    assert isinstance(Decimal(records[f"inspection:{3:032X}"]["score_rf"]), Decimal)


def test_idaho_falls_has_words_of_its_own():
    visit = {"id": "1", "type": "Regular Inspection", "date": "2026-01-01", "violations": ""}
    record = {
        "place": {"name": "Made Up Market", "address": "1 Main St, Rigby 83442"},
        "inspections": [visit | {"score_rf": "1", "score_grp": "0"}],
        "reports": {"1": {"place_type": "Convenience - 2", "violations": []}},
    }
    (e,), quality = adapter.parse({CAFE: record}, IDAHO_FALLS, TODAY)
    assert (e.establishment_type, e.inspections[0].inspection_type) == ("grocery", "routine")
    assert quality.as_dict()["unknown_values"] == {}
