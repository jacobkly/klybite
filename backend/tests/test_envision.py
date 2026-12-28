"""Snohomish County, through a fake EnvisionConnect portal. No network.

The places in fixtures/snohomish are real ones from Dec 16, 2026, without the inspectors'
free text notes.
"""

import json
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

from klybite.ingest.envision import SNOHOMISH, adapter, crawl
from klybite.ingest.envision.client import CAP, EnvisionClient

FIXTURES = Path(__file__).parent / "fixtures" / "snohomish"
TODAY = date(2026, 12, 16)
SCHOOL = "PR0006737"
QFC_DELI, QFC_BAKERY = "PR0001014", "PR0001018"
QFC_FISH = "PR0001015"  # a permit with no inspections
HERFYS, THAI, HIGH_FLYING = "PR0000574", "PR0000887", "PR0000592"


def all_places() -> list[dict]:
    return json.loads((FIXTURES / "places.json").read_text("utf-8"))


def place(fid: str, name: str = "CAFE", zip_code: str = "98201") -> dict:
    """A made up place with one permit and no inspections."""
    program = {
        "ProgramId": f"PR{fid}",
        "ProgramIdentifier": None,
        "ProgramCategory": "FOOD",
        "PE_DESCRIPTION": "SEATING 0-50 - HIGH RISK",
        "LastScore": None,
        "attachmentId": None,
    }
    return {
        "facility": {
            "FacilityId": fid,
            "FacilityName": name,
            "Address": "1 MAIN ST ",
            "CityStateZip": f"EVERETT WA {zip_code} ",
            "LastScore": None,
            "attachmentId": None,
        },
        "programs": [program],
        "inspections": {program["ProgramId"]: []},
    }


class FakePortal:
    """Searches the way the real one does: names and ZIP codes that start with the
    words, and 50 rows at most with no sign that there were more."""

    def __init__(self, places: list[dict]):
        self.places = places
        self.calls: list[str] = []
        http = httpx.Client(transport=httpx.MockTransport(self.handle))
        self.client = EnvisionClient(SNOHOMISH, client=http, delay=0, sleep=lambda s: None)

    def handle(self, request: httpx.Request) -> httpx.Response:
        endpoint = request.url.path.rsplit("/", 1)[1]
        self.calls.append(endpoint)
        q = request.url.params
        assert q["PressAgentOid"] == SNOHOMISH.press_agent
        if endpoint == "searchFacilities":
            body = json.loads(request.content)
            name, zip_code = body["FacilityName"] or "", body["Zip"] or ""
            rows = [
                f
                for f in (p["facility"] for p in self.places)
                if f["FacilityName"].startswith(name)
                and f["CityStateZip"].strip().split(" WA")[1].strip().startswith(zip_code)
            ]
            return httpx.Response(200, json=rows[:CAP])
        if endpoint == "programs":
            (p,) = (p for p in self.places if p["facility"]["FacilityId"] == q["FacilityId"])
            return httpx.Response(200, json=p["programs"])
        (i,) = (
            p["inspections"][q["ProgramId"]]
            for p in self.places
            if q["ProgramId"] in p["inspections"]
        )
        return httpx.Response(200, json=i)

    def count(self, endpoint: str) -> int:
        return self.calls.count(endpoint)


def staged(places: list[dict] | None = None):
    out, quality = adapter.parse(places or all_places(), SNOHOMISH)
    return {e.source_business_id: e for e in out}, quality


# --- listing -----------------------------------------------------------------------------


def test_listing_gets_past_the_50_row_cap():
    places = [place(f"A{i:03}", f"CAFE {i:03}", "98201") for i in range(120)]
    places += [place(f"B{i:03}", f"{i % 10} STOP", "98203-1234") for i in range(60)]
    places += [place(f"C{i:03}", "SUBWAY", "98012") for i in range(CAP - 1)]
    portal = FakePortal(places)
    out = crawl.list_places(portal.client)
    assert set(out.places) == {p["facility"]["FacilityId"] for p in places}
    assert out.gaps == set() and out.searches == portal.count("searchFacilities")


def test_listing_finds_a_place_with_no_zip_code_and_counts_it_as_a_gap():
    odd = place("X1", "ROADSIDE STAND")
    odd["facility"]["CityStateZip"] = "INDEX WA "
    out = crawl.list_places(FakePortal([place("A1"), odd]).client)
    assert set(out.places) == {"A1", "X1"} and out.gaps == {"X1"}


# --- history -----------------------------------------------------------------------------


def test_history_is_cached_and_only_new_inspections_are_fetched(tmp_path):
    portal = FakePortal(all_places())
    listed = [p["facility"] for p in portal.places]

    first, fetched = crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    assert fetched == len(portal.places) == portal.count("programs")
    assert {p["facility"]["FacilityId"]: p["inspections"] for p in first} == {
        p["facility"]["FacilityId"]: p["inspections"] for p in portal.places
    }

    portal.calls.clear()
    again, fetched = crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    assert (again, fetched, portal.calls) == (first, 0, [])

    # A new name is used right away. A new inspection refetches the place.
    renamed, inspected = listed[0], listed[1]
    renamed["FacilityName"] = "NEW NAME"
    inspected["attachmentId"] = "a newer report"
    out, fetched = crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    assert fetched == 1 and portal.count("programs") == 1
    assert "NEW NAME" in {p["facility"]["FacilityName"] for p in out}


def test_a_stopped_load_picks_up_where_it_left_off(tmp_path):
    portal = FakePortal(all_places())
    listed = [p["facility"] for p in portal.places]
    handle = portal.handle

    def breaks(request):
        if portal.count("programs") == 3:
            return httpx.Response(404)
        return handle(request)

    portal.client.client = httpx.Client(transport=httpx.MockTransport(breaks))
    with pytest.raises(httpx.HTTPStatusError):
        crawl.fetch_places(portal.client, listed, tmp_path, TODAY)

    portal.client.client = httpx.Client(transport=httpx.MockTransport(handle))
    out, fetched = crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    assert len(out) == len(listed) and fetched < len(listed)


@pytest.mark.parametrize("broken", [b"", b"\x00" * 1050, b'{"fetched": "2026-'])
def test_a_place_with_a_broken_saved_file_is_fetched_again(tmp_path, broken):
    portal = FakePortal(all_places())
    listed = [p["facility"] for p in portal.places]
    first, _ = crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    saved = tmp_path / f"{listed[0]['FacilityId']}.json"
    saved.write_bytes(broken)

    assert crawl.fetch_places(portal.client, listed, tmp_path, TODAY) == (first, 1)
    assert json.loads(saved.read_text("utf-8"))["facility"] == listed[0]


def test_the_oldest_places_are_refreshed_a_few_at_a_time(tmp_path):
    portal = FakePortal([place(f"A{i:02}") for i in range(24)])
    listed = [p["facility"] for p in portal.places]
    crawl.fetch_places(portal.client, listed, tmp_path, TODAY)
    _, soon = crawl.fetch_places(portal.client, listed, tmp_path, TODAY + timedelta(days=7))
    _, later = crawl.fetch_places(portal.client, listed, tmp_path, TODAY + timedelta(days=28))
    assert (soon, later) == (0, 2)  # 1 in 12


# --- adapter -----------------------------------------------------------------------------


def test_every_inspection_adds_up_to_the_published_score():
    out, quality = staged()
    inspections = [i for e in out.values() for i in e.inspections]
    assert len(inspections) == 48 and quality.points_unexplained == 0
    assert quality.as_dict()["unknown_values"] == {}
    for i in inspections:
        assert i.red_points + i.blue_points == i.score
        assert sum((v.points for v in i.violations), Decimal(0)) == i.score


def test_the_score_settles_which_points_a_temperature_item_got():
    out, _ = staged()
    # Marked as the 10 point kind, but the county scored it 5.
    scored_5 = out[HIGH_FLYING].inspections[0]
    assert [(v.native_code, v.points) for v in scored_5.violations] == [("21", 5)]
    newest = out[SCHOOL].inspections[-1]
    assert [(v.native_code, v.points, v.severity) for v in newest.violations] == [
        ("21", 10, "critical")
    ]


def test_points_stay_unknown_when_they_dont_explain_the_score():
    places = all_places()
    places[0]["inspections"][SCHOOL][0]["score"] = 12.0
    out, quality = staged(places)
    newest = out[SCHOOL].inspections[-1]
    assert quality.points_unexplained == 1
    assert (newest.score, newest.red_points, newest.blue_points) == (12, None, None)
    assert newest.violations[0].points is None and newest.violations[0].severity == "critical"


def test_one_permit_is_one_place():
    out, _ = staged()
    deli, bakery, fish = out[QFC_DELI], out[QFC_BAKERY], out[QFC_FISH]
    assert {e.name for e in (deli, bakery, fish)} == {"QFC #851"}
    assert (deli.establishment_type, bakery.establishment_type) == ("restaurant", "bakery")
    assert (deli.risk_level, bakery.risk_level, fish.risk_level) == ("high", "low", "medium")
    assert deli.native_attributes == {
        "facility_id": "FA0000719",
        "program_identifier": "Deli",
        "seating_range": "0-50",
    }
    assert (deli.locality, deli.region, deli.postal_code) == ("EDMONDS", "WA", "98020")
    assert fish.inspections == ()
    school = out[SCHOOL]
    assert (school.establishment_type, school.risk_level) == ("school_lunch", "unknown")


@pytest.mark.parametrize(
    ("permit", "identifier", "kind", "risk", "seats"),
    [
        ("SEATING 0-50 - HIGH RISK", None, "restaurant", "high", "0-50"),
        ("SEATING 0-50 - HIGH RISK", "DELI", "restaurant", "high", "0-50"),
        ("SEATING > 151 - MEDIUM RISK", None, "restaurant", "medium", "> 151"),
        ("SEATING 0-151+ LOW RISK", None, "restaurant", "low", None),
        ("SEATING 0-151+ LOW RISK", "Limited Grocery", "grocery", "low", None),
        ("SEATING 0-151+ LOW RISK", "Micro Market", "grocery", "low", None),
        ("SEATING 0-50 - MEDIUM RISK", "Meat/Fish", "market", "medium", "0-50"),
        ("SEATING 0-151+ LOW RISK", "COMMISSARY", "commissary", "low", None),
        ("MOBILE FOOD VEHICLE - LOW RISK", "FOOD CART", "food_truck", "low", None),
        ("MEDIUM RISK CATERING", "CATERER", "caterer", "medium", None),
        ("CATERING ENDORSEMENT", None, "caterer", "unknown", None),
        ("SCHOOLS CENTRAL KITCHEN", None, "school_lunch", "unknown", None),
        ("SCHOOL/YOUTH CONCESSION - LOW RISK", "STADIUM", "other", "low", None),
        ("DONATED FOOD DISTRIBUTING ORGANIZATION", "FOOD BANK", "institution", "unknown", None),
        ("CAMP/PARK FOOD SERVICE SEASONAL", None, "other", "unknown", None),
        ("CAMP/PARK FOOD SERVICE Y/R >150 SEATS HIGH", None, "other", "high", None),
    ],
)
def test_permit_types(permit, identifier, kind, risk, seats):
    p = place("FA1")
    p["programs"][0] |= {"PE_DESCRIPTION": permit, "ProgramIdentifier": identifier}
    out, quality = staged([p])
    (e,) = out.values()
    assert (e.establishment_type, e.risk_level) == (kind, risk)
    assert e.native_attributes.get("seating_range") == seats
    assert e.native_type == permit
    assert not quality.unknown


def test_inspection_types_and_closures():
    out, _ = staged()
    kinds = {i.native_inspection_type: i.inspection_type for i in out[THAI].inspections}
    assert kinds == {
        "ROUTINE INSPECTION": "routine",
        "ROUTINE INSPECTION - CHANGE OF OWNERSHIP": "routine",
        "REINSPECTION (NO FEE)": "follow_up",
        "REINSPECTION-FOOD  (FEE CHARGED)": "follow_up",
    }
    # The site never says if a place was closed, so we don't either.
    assert {i.closed_business for e in out.values() for i in e.inspections} == {None}


@pytest.mark.parametrize(
    ("listed", "read"),
    [
        ("711 112TH ST B1 STE ", "711 112TH ST STE B1"),
        ("1130 SE EVERETT MALL WAY B STE", "1130 SE EVERETT MALL WAY STE B"),
        ("17917 BOTHELL EVERETT HWY 101 STE", "17917 BOTHELL EVERETT HWY STE 101"),
        ("16510 SR 9 #101 STE", "16510 SR 9 STE 101"),
        ("2625 COLBY AVE 3 & 4 STE", "2625 COLBY AVE STE 3 & 4"),
        ("1001 AVENUE D B #", "1001 AVENUE D #B"),
        ("3003 W CASINO RD 40-21 BLDG", "3003 W CASINO RD BLDG 40-21"),
        # a label with nothing to label
        ("1011 1ST ST STE", "1011 1ST ST"),
        ("17927 STATE ROUTE 9 UNIT", "17927 STATE ROUTE 9"),
        ("22001 HIGHWAY 99 #300 #", "22001 HIGHWAY 99 #300"),
        # two numbers, and no way to tell which one is the unit
        ("3003 W CASINO RD 40 32 BLDG", "3003 W CASINO RD 40 32"),
        # already in order
        ("3000 184TH ST STE C", "3000 184TH ST STE C"),
        ("2000 HEWITT AVE #405", "2000 HEWITT AVE #405"),
        ("1 AVENUE D", "1 AVENUE D"),
    ],
)
def test_units_read_in_the_usual_order(listed, read):
    p = place("FA1")
    p["facility"]["Address"] = listed
    (e,) = staged([p])[0].values()
    assert e.address_line1 == read


def test_new_values_are_reported_and_other_permits_left_out():
    places = all_places()
    places[0]["programs"][0]["PE_DESCRIPTION"] = "SPACE STATION - HIGH RISK"
    places[0]["inspections"][SCHOOL][0]["service"] = "DRONE VISIT"
    places[2]["programs"][0]["ProgramCategory"] = "POOL"
    out, quality = staged(places)
    assert quality.as_dict()["unknown_values"] == {
        "service": {"DRONE VISIT": 1},
        "permit_type": {"SPACE STATION - HIGH RISK": 1},
    }
    assert out[SCHOOL].establishment_type == "other" and out[SCHOOL].risk_level == "high"
    assert HERFYS not in out and quality.not_food == 1
