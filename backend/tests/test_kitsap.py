"""Reading Kitsap County's list and history pages. The fixtures are real pages from 2026-12-29."""

import json
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

from klybite.ingest.kitsap import HISTORY_URL, adapter, crawl
from klybite.ingest.kitsap.page import PageChanged, Unavailable, rows
from klybite.ingest.polite import PoliteClient

FIXTURES = Path(__file__).parent / "fixtures" / "kitsap"
TODAY = date(2026, 12, 29)
WOK, TRUCK, HOTEL, TEST_ROW = "KC2417", "MU0053", "BR1430", "FSE3624"


def listing() -> dict[str, dict]:
    found = json.loads((FIXTURES / "listing.json").read_text("utf-8"))["features"]
    return {f["attributes"]["EstID"].strip(): dict(f["attributes"]) for f in found}


def html(pid: str) -> str:
    return (FIXTURES / f"{pid}.html").read_text("utf-8")


class FakeSite:
    def __init__(self, places=None, status=200, extra=None):
        self.places = listing() if places is None else places
        self.status, self.extra = status, extra or {}
        self.pages: dict[str, str] = {}
        self.calls: list[str] = []
        self.client = PoliteClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)),
            sleep=lambda s: None,
        )

    def handle(self, request):
        url = str(request.url)
        if not url.startswith(HISTORY_URL):
            self.calls.append("list")
            body = {"features": [{"attributes": p} for p in self.places.values()]} | self.extra
            return httpx.Response(self.status, json=body)
        pid = url.removeprefix(HISTORY_URL)
        self.calls.append(pid)
        return httpx.Response(self.status, text=self.pages.get(pid) or html(pid))


def parse_all():
    places = [{"place": p, "inspections": rows(html(pid))} for pid, p in listing().items()]
    staged, quality = adapter.parse(places, TODAY)
    return {e.source_business_id: e for e in staged}, quality


def visit(score: str, *parts, kind="ROUTINE INSPECTION.", day="12/01/2026"):
    """What comes out for one row."""
    row = {"date": day, "score": score, "city": "X", "description": [[None, kind], *parts]}
    places = [{"place": listing()[WOK], "inspections": [row]}]
    [place], quality = adapter.parse(places, TODAY)
    return next(iter(place.inspections), None), quality


# --- the page -------------------------------------------------------------------------


def test_a_page_with_no_inspections_is_empty_and_a_strange_one_fails():
    assert rows(html(HOTEL)) == []
    with pytest.raises(PageChanged):
        rows("<html><body>Down for maintenance</body></html>")
    with pytest.raises(PageChanged):
        rows(html(WOK).replace(">Score<", ">Grade<"))


UPGRADING = (
    '<div class="alert alert-danger" role="alert"><strong>We are currently upgrading the system. '
    "Please try again tomorrow.</strong></div>"
)


def test_the_sites_own_try_later_notice_is_not_a_new_layout():
    with pytest.raises(Unavailable):
        rows(UPGRADING)


def test_the_headings_the_county_renamed_read_the_same():
    """It went from "Inspection Date" and "View Report" to these on Dec 29, 2026."""
    old = html(WOK)
    new = old.replace(">Inspection Date<", ">Inspection date<").replace(
        ">View Report</th>", ">Report</th>"
    )
    assert new.count(">Inspection date<") == new.count(">Report</th>") == 1
    assert rows(new) == rows(old) != []


def test_colors_and_text_come_out_of_the_page():
    first = rows(html("KC0367"))[1]
    assert first == {
        "date": "09/08/2026",
        "score": "93.75",
        "city": "PORT ORCHARD",
        "description": [
            [None, "ROUTINE INSPECTION."],
            ["red", "Improper hot holding temperature (less than 130F)."],
        ],
    }


# --- the mapping ----------------------------------------------------------------------


def test_every_score_in_the_fixtures_is_explained():
    places, quality = parse_all()
    assert quality.as_dict()["unknown_values"] == {} and quality.points_unexplained == 0
    assert quality.attempted > 0
    visits = [i for e in places.values() for i in e.inspections]
    scored = [i for i in visits if i.score is not None]
    assert scored and all((100 - i.score) * 4 == i.red_points + i.blue_points for i in scored)
    assert len({i.source_inspection_id for i in visits}) == len(visits)


def test_a_closure_keeps_minor_violations_minor():
    places, _ = parse_all()
    day = date(2024, 4, 1)
    [i] = [i for i in places[WOK].inspections if i.inspection_date == day]
    assert i.closed_business and i.result_normalized == "closed"
    assert i.native_result == adapter.CLOSED
    assert (i.score, i.red_points, i.blue_points) == (Decimal("79.25"), 75, 8)
    minor = [v.native_code for v in i.violations if v.severity == "non_critical"]
    assert minor == ["30", "32"]
    assert not any("CLOSURE" in v.original_text for v in i.violations)


def test_other_words_about_a_closure_are_not_a_no():
    i, quality = visit("100.00", ["red", "ESTABLISHMENT CLOSURE: something new."])
    assert i.closed_business is None
    assert quality.unknown["wording"]


def test_cold_holding_takes_the_points_that_fit_the_score():
    cold = ["red", "Improper cold holding temperatures."]
    assert visit("97.50", cold)[0].red_points == 10
    assert visit("98.75", cold)[0].red_points == 5
    i, quality = visit("90.00", cold)
    assert i.score == 90 and i.red_points is None and i.violations[0].points is None
    assert quality.points_unexplained == 1


def test_new_wording_keeps_its_color_and_gets_no_points():
    i, quality = visit("98.75", ["blue", "Something nobody has seen."])
    [v] = i.violations
    assert (v.severity, v.native_code, v.points, i.red_points) == ("non_critical", None, None, None)
    assert quality.unknown["wording"] == {"Something nobody has seen.": 1}


def test_a_visit_where_nobody_was_inspected_is_left_out():
    i, quality = visit("", kind=adapter.ATTEMPTED)
    assert i is None and quality.attempted == 1


@pytest.mark.parametrize(
    ("kind", "ours"),
    [("PROBATION", "follow_up"), ("PRE-OP", "pre_opening"), ("COMPLAINT", "complaint")],
)
def test_types_of_inspection(kind, ours):
    i, _ = visit("N/A", kind=f"{kind} INSPECTION.")
    assert i.inspection_type == ours and i.native_inspection_type == f"{kind} INSPECTION"
    assert i.score is None and i.red_points is None


def test_two_of_a_kind_on_one_day_get_their_own_keys():
    row = {"date": "12/01/2026", "score": "N/A", "city": "X"}
    row["description"] = [[None, "COMPLAINT INSPECTION."]]
    [place], _ = adapter.parse([{"place": listing()[WOK], "inspections": [row, row]}], TODAY)
    key = f"{WOK}|2026-12-01|complaint"
    assert [i.source_inspection_id for i in place.inspections] == [key, f"{key}|2"]


def test_a_date_in_the_future_is_left_out():
    i, quality = visit("100.00", day="01/05/2027")
    assert i is None and quality.unknown["date"] == {"2027-01-05": 1}


def test_places():
    places, _ = parse_all()
    assert TEST_ROW not in places
    wok, truck = places[WOK], places[TRUCK]
    assert wok.published_rating == "NEEDS IMPROVEMENT" and wok.risk_level == "unknown"
    assert (wok.locality, wok.region, wok.postal_code) == ("SILVERDALE", "WA", "98383")
    # Its address is the health district's own office
    assert truck.establishment_type == "food_truck"
    assert truck.address_line1 is truck.locality is truck.postal_code is None


def test_a_caterer_keeps_its_city_and_not_its_address():
    place = listing()[WOK] | {"Type": "CATERER WITH COMMISSARY"}
    [e], _ = adapter.parse([{"place": place, "inspections": []}], TODAY)
    assert e.address_line1 is None and e.locality == "SILVERDALE"


# --- the pull -------------------------------------------------------------------------


def fetch(site, tmp_path, today=TODAY):
    return crawl.fetch_places(site.client, crawl.list_places(site.client), tmp_path, today)


def test_a_stopped_pull_picks_up_where_it_left_off(tmp_path):
    site = FakeSite()
    site.pages[TRUCK] = "<html>broken</html>"
    with pytest.raises(PageChanged, match=TRUCK):
        fetch(site, tmp_path)
    done = len(site.calls) - 2  # the list, and the page that broke
    site.pages.clear()
    places, fetched = fetch(site, tmp_path)
    assert done > 0 and fetched["places_fetched"] == len(places) - done


def test_a_page_the_site_cant_show_is_left_for_next_time(tmp_path):
    site = FakeSite()
    site.pages[WOK] = UPGRADING
    places, counts = fetch(site, tmp_path)
    assert counts == {"places_fetched": 7, "places_failed": 1}
    assert WOK not in {p["place"]["EstID"].strip() for p in places}
    site.pages.clear()
    places, counts = fetch(site, tmp_path)
    assert counts == {"places_fetched": 1, "places_failed": 0} and len(places) == 8


def test_a_page_that_breaks_later_keeps_the_copy_we_saved(tmp_path):
    site = FakeSite()
    fetch(site, tmp_path)
    site.places[WOK]["LastScore"] = 100
    site.pages[WOK] = UPGRADING
    places, counts = fetch(site, tmp_path, TODAY + timedelta(days=1))
    [wok] = [p for p in places if p["place"]["EstID"].strip() == WOK]
    assert wok["inspections"] == rows(html(WOK)) and counts["places_failed"] == 1
    site.pages.clear()
    _, counts = fetch(site, tmp_path, TODAY + timedelta(days=2))
    assert counts == {"places_fetched": 1, "places_failed": 0}


def test_a_site_that_is_down_stops_the_pull(tmp_path):
    site = FakeSite()
    site.pages = dict.fromkeys(site.places, UPGRADING)
    with pytest.raises(Unavailable):
        fetch(site, tmp_path)
    assert len(site.calls) == 1 + crawl.MAX_IN_A_ROW


def test_later_pulls_fetch_changes_and_a_quarter_of_the_rest(tmp_path):
    site = FakeSite()
    fetch(site, tmp_path)
    site.places[WOK]["LastScore"] = 100
    site.places[HOTEL]["EstName"] = "NEW NAME"
    places, counts = fetch(site, tmp_path, TODAY + timedelta(days=1))
    assert counts["places_fetched"] == 1 and site.calls[-1] == WOK
    assert "NEW NAME" in {p["place"]["EstName"] for p in places}
    _, counts = fetch(site, tmp_path, TODAY + timedelta(days=7))
    assert counts["places_fetched"] == 2  # a quarter of 8


@pytest.mark.parametrize("extra", [{"exceededTransferLimit": True}, {"features": None}])
def test_a_cut_or_broken_list_fails(extra):
    site = FakeSite(extra=extra)
    if extra.get("features", 1) is None:
        site.handle = None
        site.client.client = httpx.Client(
            transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"error": "x"}))
        )
    with pytest.raises(PageChanged):
        crawl.list_places(site.client)
