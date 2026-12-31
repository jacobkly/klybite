"""Mason County's portal: the search, the inspections and the PDF reports. No network.

The portal's answers and reports name owners, managers and inspectors, so everything here is
made up, laid out like the real thing as of Dec 31, 2026.
"""

import re
from datetime import date, timedelta
from decimal import Decimal
from functools import cache

import httpx
import pytest
from test_pierce import draw

from klybite.ingest import pdf
from klybite.ingest.mason import adapter, crawl, report
from klybite.ingest.mason.client import MasonClient, PageChanged

TODAY = date(2026, 12, 31)
KNOWN = adapter.items(adapter.CODE_SET)
DINER, CAFE, TRUCK = "1-7", "1-12", "2-7"  # the two forms number their places separately
PEOPLE = ("Jane Owner", "360-555-0100", "jane@example.com", "PO Box 1")


# --- a made-up portal -----------------------------------------------------------------


@cache
def a_report(total: int, red: int, *marked, items=50) -> bytes:
    """A form with every item on it, 25 on each half. `marked` is (item, marks, points)."""
    texts, boxes = [], []

    def cell(x, y, width, text=""):
        boxes.append((x, y, width, 12))
        if text != "":
            texts.append((x + 2, y + 9, False, str(text)))

    cell(10, 20, 200, "Person In Charge: Jane Owner")
    cell(210, 20, 100, f"Total Points: {total}")
    cell(310, 20, 100, f"Red Points: {red}")
    found = {item: (marks, points) for item, marks, points in marked}
    for n in range(1, items + 1):
        marks, points = found.get(n, (("IN",), int(KNOWN[f"{n:02}"].points[-1])))
        x, y = (10, 40 + 12 * n) if n <= 25 else (306, 40 + 12 * (n - 25))
        cell(x, y, 20, n)
        cell(x + 20, y, 30, next((m for m in marks if m in ("IN", "OUT")), ""))
        cell(x + 50, y, 150, f"Rule {n} is followed")
        cell(x + 200, y, 25, "CDI" if "CDI" in marks else "")
        cell(x + 225, y, 15, "R" if "R" in marks else "")
        cell(x + 240, y, 25, "" if points is None else points)
    for y, name, points in ((360, "Red Points", red), (372, "Blue Points", total - red)):
        cell(10, y, 200, name)
        cell(210, y, 60, points)
    notes = [(30, 60, False, "21 Jane Owner said the fridge broke")]
    return draw(texts, notes, boxes=boxes)


COLD = (21, ("OUT", "CDI"), 5)
FLOORS = (48, ("OUT",), 2)


def visit(iid: int, day: str, points: int = 0, purpose="1", **place) -> dict:
    """One inspection, with the people the portal sends along."""
    owner, phone, email, box = PEOPLE
    return {
        "id": iid, "inspectionDate": f"{day}T00:00:00", "purposeofInspection": purpose,
        "permit": "FE-1", "establishmentType": "Annual Food Establishment",
        "riskCategory": "High", "totalPoint": str(points), "isDeleted": False,
        "sign1": owner, "comments": f"{owner} was there", "email": email,
        "estName": {
            "estName": "Harbor Diner", "estAddress": "10 W Example St", "estCity": "Shelton",
            "estState": "WA", "estZipCode": "98584-1234", "permit": "FE-1", "isDeleted": False,
            "ownerName": owner, "ownerPhone": phone, "ownerEmail": email, "maAddress": box,
        } | place,
    }  # fmt: skip


class FakeSite:
    def __init__(self, status=200):
        self.status = status
        self.places = {
            DINER: [visit(1, "2026-10-01", 7), visit(2, "2025-10-01")],
            CAFE: [visit(3, "2026-09-01", estName="Bay Cafe"),
                   visit(4, "2026-08-01", 7, "2", estName="Bay Cafe")],
            TRUCK: [visit(1, "2026-05-01", 5, estName="Taco Truck", estAddress="1 Home Rd")
                    | {"establishmentType": "Mobile Food Establishment"}],
        }  # fmt: skip
        self.reports = {
            "1-1": a_report(7, 5, COLD, FLOORS),
            "1-4": a_report(7, 5, COLD, FLOORS),
            "2-1": a_report(5, 5, COLD),
        }
        self.calls: list[str] = []
        self.client = MasonClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)), sleep=lambda s: None
        )

    def handle(self, request):
        path, ask = request.url.path.rsplit("/", 1)[-1], request.url.params
        if path == "AutoComplete":
            asked = dict(httpx.QueryParams(request.content.decode()))
            self.calls.append("search")
            rows = [
                {"label": v["estName"]["estName"], "val": key.split("-")[1]}
                for key, visits in self.places.items()
                for v in visits
                if key.startswith(asked["Form"] + "-")
                and v["estName"]["estName"].lower().startswith(asked["prefix"])
            ]
            return httpx.Response(self.status, json=rows)
        if path == "GetAllInspection":
            key = f"{ask['formid']}-{ask['Estid']}"
            self.calls.append(key)
            return httpx.Response(self.status, json={"data": self.places[key]})
        form = {"GeneratePermitCertificatepdf": "1", "GeneratePermitCertificatepdfM": "2"}[path]
        self.calls.append(f"report {form}-{ask['id']}")
        return httpx.Response(self.status, content=self.reports[f"{form}-{ask['id']}"])


def fetch(site, cache, today=TODAY):
    pull = crawl.Crawl(site.client, cache, today)
    return pull.places(crawl.list_places(site.client)), pull.counts


def one(cache, *visits, **reports):
    """What comes out for one place, and what didn't fit."""
    site = FakeSite()
    site.places = {DINER: list(visits)}
    site.reports |= {k.replace("_", "-"): v for k, v in reports.items()}
    [*places], quality = adapter.parse(fetch(site, cache)[0], TODAY)
    return (places[0] if places else None), quality


# --- the report -----------------------------------------------------------------------


def test_a_report_gives_its_totals_and_what_was_marked():
    kept = report.read(a_report(7, 5, COLD, FLOORS))
    assert (kept["total"], kept["red"], kept["blue"]) == (7, 5, 2)
    assert kept["marked"] == [
        {"item": "21", "marks": ["OUT", "CDI"], "title": "Rule 21 is followed", "printed": 5},
        {"item": "48", "marks": ["OUT"], "title": "Rule 48 is followed", "printed": 2},
    ]
    assert [(v.item, v.points) for v in report.violations(kept, KNOWN)] == [("21", 5), ("48", 2)]


def test_a_clean_report_has_no_violations():
    kept = report.read(a_report(0, 0))
    assert kept["marked"] == [] and report.violations(kept, KNOWN) == []


def test_names_and_notes_are_never_kept():
    data = a_report(7, 5, COLD, FLOORS)
    assert "Jane" in " ".join(ln.text for ln in pdf.lines(data))
    assert "Jane" not in str(report.read(data))


def test_an_item_fixed_on_the_spot_counts_when_the_total_says_so():
    fixed = (41, ("CDI",), 5)
    [v] = report.violations(report.read(a_report(5, 0, fixed)), KNOWN)
    assert (v.item, v.points) == ("41", 5)
    [v] = report.violations(report.read(a_report(2, 0, fixed, FLOORS)), KNOWN)
    assert v.item == "48"


def test_the_points_on_the_report_win_over_the_state_form():
    """For a while the county's form printed 5 for item 25, which is 10 on the state's."""
    kept = report.read(a_report(30, 30, (17, ("OUT",), 25), (25, ("OUT",), 5)))
    assert [(v.item, v.points) for v in report.violations(kept, KNOWN)] == [("17", 25), ("25", 5)]


@pytest.mark.parametrize("points", [5, 10])
def test_a_blank_takes_the_value_that_fits_the_total(points):
    kept = report.read(a_report(points, points, (21, ("OUT",), None)))
    assert [v.points for v in report.violations(kept, KNOWN)] == [points]


def test_points_that_dont_add_up_are_not_used():
    kept = report.read(a_report(9, 7, COLD, FLOORS))
    assert report.violations(kept, KNOWN) is None


def test_a_form_we_dont_know_is_unread():
    with pytest.raises(report.Unread, match="usual form"):
        report.read(a_report(0, 0, items=49))
    with pytest.raises(report.Unread, match="picture"):
        report.read(draw([]))
    with pytest.raises(pdf.Unreadable):
        report.read(b"<html>Not found</html>")


# --- the pull -------------------------------------------------------------------------


def test_the_list_keeps_the_two_forms_apart():
    site = FakeSite()
    assert crawl.list_places(site.client) == {DINER: 2, CAFE: 2, TRUCK: 1}
    assert len(site.calls) == 2 * len(crawl.STARTS)


def test_nothing_about_a_person_is_saved(tmp_path):
    fetch(FakeSite(), tmp_path)
    saved = "".join(p.read_text("utf-8") for p in tmp_path.iterdir())
    assert "Harbor Diner" in saved
    assert not [p for p in PEOPLE if p in saved] and "comments" not in saved


def test_only_reports_with_points_are_fetched(tmp_path):
    site = FakeSite()
    _, counts = fetch(site, tmp_path)
    assert [c for c in site.calls if "report" in c] == ["report 1-4", "report 1-1", "report 2-1"]
    assert counts == {"places_fetched": 3, "reports_fetched": 3, "reports_unread": 0}


def test_later_pulls_fetch_new_inspections_and_a_quarter_of_the_rest(tmp_path):
    site = FakeSite()
    fetch(site, tmp_path)
    site.places[DINER].append(visit(9, "2026-12-30"))
    places, counts = fetch(site, tmp_path, TODAY + timedelta(days=1))
    # A report we've read isn't fetched again
    assert counts == {"places_fetched": 1, "reports_fetched": 0, "reports_unread": 0}
    assert sorted(len(p["visits"]) for p in places) == [1, 2, 3]
    _, counts = fetch(site, tmp_path, TODAY + timedelta(days=8))
    assert counts["places_fetched"] == 1


def test_a_corrected_total_reads_the_report_again(tmp_path):
    site = FakeSite()
    fetch(site, tmp_path)
    site.places[TRUCK] = [site.places[TRUCK][0] | {"totalPoint": "7"}]
    site.reports["2-1"] = a_report(7, 5, COLD, FLOORS)
    for week in (1, 2, 3):  # every place comes up within a few pulls
        places, _ = fetch(site, tmp_path, TODAY + timedelta(days=8 * week))
    [truck] = [p for p in places if p["key"] == TRUCK]
    assert truck["visits"][0]["report"]["total"] == 7


def test_a_stopped_pull_picks_up_where_it_left_off(tmp_path):
    site = FakeSite()
    whole, site.places[TRUCK] = site.places[TRUCK], [{"estName": {"estName": "Taco Truck"}}]
    with pytest.raises(PageChanged, match=TRUCK):
        fetch(site, tmp_path)
    site.places[TRUCK] = whole
    _, counts = fetch(site, tmp_path)
    assert counts["places_fetched"] == 1


def test_reports_that_all_fail_stop_the_pull(tmp_path):
    site = FakeSite()
    site.places = {DINER: [visit(i, "2026-10-01", 5) for i in range(1, 9)]}
    site.reports = {f"1-{i}": b"Sorry" for i in range(1, 9)}
    with pytest.raises(pdf.Unreadable):
        fetch(site, tmp_path)
    assert len([c for c in site.calls if "report" in c]) == crawl.MAX_IN_A_ROW


# --- the mapping ----------------------------------------------------------------------


def test_places(tmp_path):
    staged, quality = adapter.parse(fetch(FakeSite(), tmp_path)[0], TODAY)
    diner, truck = (next(e for e in staged if e.source_business_id == k) for k in (DINER, TRUCK))
    assert (diner.name, diner.address_line1, diner.postal_code, diner.risk_level) == (
        "Harbor Diner", "10 W Example St", "98584", "high",
    )  # fmt: skip
    assert truck.establishment_type == "food_truck" and truck.locality == "Shelton"
    assert truck.address_line1 is truck.postal_code is None
    ids = [i.source_inspection_id for e in staged for i in e.inspections]
    assert len(set(ids)) == len(ids) == 5  # both forms have an inspection 1
    assert quality.as_dict() == {
        "unknown_values": {}, "reports_unread": {}, "points_unexplained": 0,
        "totals_disagree": 0, "deleted": 0,
    }  # fmt: skip


def test_an_inspection(tmp_path):
    place, _ = one(tmp_path, visit(1, "2026-10-01", 7))
    [i] = place.inspections
    assert (i.score, i.red_points, i.blue_points, i.score_direction) == (7, 5, 2, "lower_better")
    assert (i.inspection_type, i.native_inspection_type) == ("routine", "Routine")
    # The portal says nothing about passing or closing, so neither do we
    assert i.closed_business is i.native_result is None and i.result_normalized == "unknown"
    assert [(v.native_code, v.severity, v.points) for v in i.violations] == [
        ("21", "critical", 5), ("48", "non_critical", 2),
    ]  # fmt: skip


def test_a_perfect_score_needs_no_report(tmp_path):
    place, _ = one(tmp_path, visit(2, "2026-10-01"))
    [i] = place.inspections
    assert i.score == i.red_points == i.blue_points == Decimal(0) and i.violations == ()


def test_a_report_that_disagrees_with_the_site_leaves_the_points_out(tmp_path):
    place, quality = one(tmp_path, visit(1, "2026-10-01", 40))
    [i] = place.inspections
    assert i.score == 40 and i.red_points is None and i.violations == ()
    assert quality.totals_disagree == 1


def test_violations_that_dont_add_up_show_without_points(tmp_path):
    place, quality = one(tmp_path, visit(1, "2026-10-01", 9), **{"1_1": a_report(9, 7, COLD)})
    [i] = place.inspections
    assert i.red_points is None and [v.points for v in i.violations] == [None]
    assert quality.points_unexplained == 1


def test_a_report_we_cant_read_leaves_the_score(tmp_path):
    place, quality = one(tmp_path, visit(1, "2026-10-01", 7), **{"1_1": b"%PDF-1.4 broken"})
    [i] = place.inspections
    assert i.score == 7 and i.red_points is None and i.violations == ()
    assert sum(quality.reports_unread.values()) == 1


@pytest.mark.parametrize(("purpose", "kind"), [("2", "follow_up"), ("3", "pre_opening"),
                                               ("6", "complaint"), ("8", "other")])  # fmt: skip
def test_types_of_inspection(tmp_path, purpose, kind):
    place, quality = one(tmp_path, visit(2, "2026-10-01", purpose=purpose))
    assert place.inspections[0].inspection_type == kind
    assert ("purpose" in quality.unknown) == (purpose == "8")


def test_what_the_county_deleted_and_dates_ahead_are_left_out(tmp_path):
    gone = visit(3, "2026-10-01") | {"isDeleted": True}
    place, quality = one(tmp_path / "a", gone, visit(2, "2025-10-01"), visit(5, "2027-02-01"))
    assert [i.source_inspection_id for i in place.inspections] == ["1-2"]
    assert quality.unknown["date"] == {"2027-02-01": 1}
    place, quality = one(tmp_path / "b", visit(2, "2025-10-01", isDeleted=True))
    assert place is None and quality.deleted == 1


def test_the_search_only_asks_for_letters_and_digits():
    assert re.fullmatch(r"[a-z]{26}\d{10}", crawl.STARTS)
