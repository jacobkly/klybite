"""Derived endpoints against the King fixtures: nearby, similar, areas, feeds, facets."""

import math
from datetime import UTC, datetime, time, timedelta

import pytest
from conftest import pid

from klybite.api import v1

pytestmark = pytest.mark.anyio

OLD_FIFTH = "PFE-PR-3126712"  # A, 0 red points, 98115
ZOUAVE = "PFE-PR-3126713"  # NEW, 98115, no coordinates here
SEVEN_ELEVEN = "PFE-PR-3126716"  # A, 3.33
SCOOTERS = "PFE-PR-3126760"  # D
MED_MIX = "PFE-PR-3130890"  # food truck, B
WIRED = "PFE-PR-3131885"  # A, 0, Lake Forest Park

# Degrees north of one starting point. 0.0009 degrees of latitude is about 100 m.
PLACES = {OLD_FIFTH: 0.0, MED_MIX: 0.00045, SCOOTERS: 0.0009, SEVEN_ELEVEN: 0.0045, WIRED: 0.027}


@pytest.fixture
async def mapped(api, db):
    ids = {}
    for bid, dlat in PLACES.items():
        ids[bid] = await pid(db, bid)
        await db.execute(
            "update establishment set geom = st_setsrid(st_makepoint(-122.3, $1), 4326) "
            "where public_id = $2",
            47.6 + dlat,
            ids[bid],
        )
    ids[ZOUAVE] = await pid(db, ZOUAVE)
    return ids


def ids_of(items):
    return [x["id"] for x in items]


async def test_nearby_sorted_by_distance(api, mapped):
    r = await api.get(f"/v1/places/{mapped[SCOOTERS]}/nearby", params={"limit": 5})
    assert r.status_code == 200
    data = r.json()["data"]
    order = [MED_MIX, OLD_FIFTH, SEVEN_ELEVEN, WIRED]
    assert ids_of(data) == [mapped[b] for b in order]
    dists = [x["distance_m"] for x in data]
    assert dists == sorted(dists) and 40 <= dists[0] <= 60

    only = await api.get(
        f"/v1/places/{mapped[SCOOTERS]}/nearby", params={"type": "restaurant", "limit": 2}
    )
    assert ids_of(only.json()["data"]) == [mapped[OLD_FIFTH], mapped[SEVEN_ELEVEN]]


async def test_nearby_distances_follow_the_list_order(api, mapped, db):
    """East-west and north-south meters differ between the sphere the index sorts on and
    the spheroid. Two places about 2 km away in those two directions used to come back as
    2006 m and then 2003 m."""
    lat = 47.6 + PLACES[SCOOTERS]
    r = 6371008.8
    east = math.degrees(2000 / (r * math.cos(math.radians(lat))))
    north = math.degrees(2003 / r)
    for bid, lng, lt in ((SEVEN_ELEVEN, -122.3 + east, lat), (WIRED, -122.3, lat + north)):
        await db.execute(
            "update establishment set geom = st_setsrid(st_makepoint($1, $2), 4326) "
            "where public_id = $3",
            lng,
            lt,
            mapped[bid],
        )
    data = (await api.get(f"/v1/places/{mapped[SCOOTERS]}/nearby")).json()["data"]
    assert ids_of(data)[-2:] == [mapped[SEVEN_ELEVEN], mapped[WIRED]]
    dists = [x["distance_m"] for x in data]
    assert dists == sorted(dists)
    assert dists[-2:] == [2000, 2003]


async def test_local_context_counts_tiers_within_500_m(api, mapped, monkeypatch):
    ctx = (await api.get(f"/v1/places/{mapped[SCOOTERS]}")).json()["data"]["local_context"]
    # Med Mix 50 m, Old Fifth 100 m and 7-Eleven 400 m away. Wired is 2.9 km away.
    assert ctx["radius_m"] == 500 and ctx["places"] == 3 and ctx["rated"] == 3
    assert ctx["tier_counts"] == {"A": 2, "B": 1, "C": 0, "D": 0, "NEW": 0, "UNRATED": 0}
    assert ctx["enough_data"] is False and ctx["avg_metric"] is None

    monkeypatch.setattr(v1, "LOCAL_MIN_RATED", 3)
    ctx = (await api.get(f"/v1/places/{mapped[SCOOTERS]}")).json()["data"]["local_context"]
    assert ctx["enough_data"] is True
    assert ctx["avg_metric"] is not None

    alone = (await api.get(f"/v1/places/{mapped[ZOUAVE]}")).json()["data"]
    assert alone["local_context"] is None


async def test_places_at_the_same_spot_keep_one_order(api, mapped, db):
    """Two places in one building are the same distance away. They used to come back in
    whatever order Postgres found them, so the list and its ETag could change."""
    await db.execute(
        "update establishment set geom = (select geom from establishment where public_id = $1) "
        "where public_id = $2",
        mapped[SEVEN_ELEVEN],
        mapped[OLD_FIFTH],
    )
    pair = sorted([mapped[OLD_FIFTH], mapped[SEVEN_ELEVEN]])
    for _ in range(3):
        near = (await api.get(f"/v1/places/{mapped[SCOOTERS]}/nearby")).json()["data"]
        assert ids_of(near)[1:3] == pair
        same = (await api.get(f"/v1/places/{mapped[SCOOTERS]}/similar")).json()["data"]
        assert ids_of(same["same_type_nearby"]) == pair


async def test_nearby_without_a_location_is_empty(api, mapped):
    r = await api.get(f"/v1/places/{mapped[ZOUAVE]}/nearby")
    assert r.status_code == 200 and r.json()["data"] == []


async def test_nearby_skips_permanently_closed(api, mapped, db):
    await db.execute(
        "update establishment set status = 'closed_permanently' where public_id = $1",
        mapped[MED_MIX],
    )
    r = await api.get(f"/v1/places/{mapped[SCOOTERS]}/nearby", params={"limit": 1})
    assert ids_of(r.json()["data"]) == [mapped[OLD_FIFTH]]


async def test_a_place_the_county_dropped_is_only_on_its_own_page(api, mapped, db):
    """`unknown` is what the ingest sets when the source stops listing a place."""
    gone = mapped[SCOOTERS]
    king = {"jurisdiction": "us-wa-king"}

    async def everywhere():
        near = await api.get(f"/v1/places/{mapped[MED_MIX]}/nearby")
        pins = (await api.get("/v1/pins/us-wa-king")).json()
        facets = (await api.get("/v1/facets", params=king)).json()["data"]
        places = (await api.get("/v1/jurisdictions")).json()["data"]
        search = [
            (await api.get("/v1/search", params={"q": q})).json()["data"]
            for q in ("scooters", "scooter s burgers")
        ]
        context = (await api.get(f"/v1/places/{mapped[MED_MIX]}")).json()["data"]
        return {
            "nearby": gone in ids_of(near.json()["data"]),
            "pins": gone in [row[0] for row in pins["rows"]],
            "search": any(gone in ids_of(s) for s in search),
            "D in facets": facets["tier"].get("D", 0),
            "places": next(j["places"] for j in places if j["slug"] == "us-wa-king"),
            "D nearby": context["local_context"]["tier_counts"]["D"],
        }

    assert await everywhere() == {
        "nearby": True,
        "pins": True,
        "search": True,
        "D in facets": 1,
        "places": 6,
        "D nearby": 1,
    }
    await db.execute("update establishment set status = 'unknown' where public_id = $1", gone)
    assert await everywhere() == {
        "nearby": False,
        "pins": False,
        "search": False,
        "D in facets": 0,
        "places": 5,
        "D nearby": 0,
    }

    page = await api.get(f"/v1/places/{gone}")
    assert page.status_code == 200
    assert page.json()["data"]["status"] == "unknown"
    assert page.json()["data"]["klybite"]["tier"] == "D"  # its record stays


async def test_similar_same_type_and_better(api, mapped):
    d = (await api.get(f"/v1/places/{mapped[SCOOTERS]}/similar")).json()["data"]
    # Same type within 1.5 km: the food truck and the place 3 km away are left out
    assert ids_of(d["same_type_nearby"]) == [mapped[OLD_FIFTH], mapped[SEVEN_ELEVEN]]
    # Better than D, best first
    assert ids_of(d["better_nearby"]) == [mapped[OLD_FIFTH], mapped[SEVEN_ELEVEN]]

    # An A place compares on red points
    d = (await api.get(f"/v1/places/{mapped[SEVEN_ELEVEN]}/similar")).json()["data"]
    assert ids_of(d["better_nearby"]) == [mapped[OLD_FIFTH]]
    d = (await api.get(f"/v1/places/{mapped[OLD_FIFTH]}/similar")).json()["data"]
    assert d["better_nearby"] == []


async def test_area_zip(api, mapped):
    r = await api.get("/v1/areas/zip/98115")
    assert r.status_code == 200
    a = r.json()["data"]
    assert (a["kind"], a["key"], a["places"], a["rated"]) == ("zip", "98115", 2, 1)
    assert a["tier_counts"] == {"A": 1, "B": 0, "C": 0, "D": 0, "NEW": 1}
    assert a["avg_metric"] is None  # fewer than three rated places
    assert a["jurisdiction_avg_metric"] is not None
    assert ids_of(a["top_rated"]) == [mapped[OLD_FIFTH]]
    for v in a["common_violations"]:
        assert 0 < v["share_of_inspections"] <= 1
        assert not v["text"][:1].isdigit()  # code prefix removed


async def test_area_city_and_misses(api):
    a = (await api.get("/v1/areas/city/lake-forest-park")).json()["data"]
    assert (a["key"], a["name"], a["places"]) == ("lake-forest-park", "Lake Forest Park", 1)
    assert (a["basis"], a["has_boundary"]) == ("address", False)  # no outlines loaded
    seattle = (await api.get("/v1/areas/city/seattle")).json()["data"]
    assert seattle["rated"] >= 3 and seattle["avg_metric"] is not None
    assert (await api.get("/v1/areas/zip/99999")).status_code == 404
    hood = await api.get("/v1/areas/neighborhood/wallingford")
    assert hood.status_code == 404
    assert hood.headers["content-type"] == "application/problem+json"
    assert (await api.get("/v1/areas/county/king")).status_code == 404
    assert (await api.get("/v1/areas/state/wa")).status_code == 422


async def test_feeds(api):
    r = await api.get("/v1/feeds", params={"jurisdiction": "us-wa-king"})
    assert r.status_code == 200
    d = r.json()["data"]
    rank = {"A": 1, "B": 2, "C": 3, "D": 4}
    assert d["biggest_improvements"], "fixtures have one place that went from B to A"
    for x in d["biggest_improvements"]:
        assert rank[x["klybite"]["tier"]] < rank[x["was"]["tier"]]
        assert x["was"]["as_of"] == "2025-11-19"
    assert d["counts"]["improved_to_a_or_b_12m"] == 0  # nobody went from C or D to A or B
    for x in d["recent_closures"]:
        assert x["closed_on"]
    assert (await api.get("/v1/feeds", params={"jurisdiction": "nope"})).status_code == 404


async def test_recently_inspected_skips_future_dates_and_lists_rated_places_first(api, db):
    """Counties sometimes publish an inspection dated after today. The record stays as it
    is, it just can't top this feed."""
    today = await db.fetchval("select (now() at time zone 'America/Los_Angeles')::date")
    # Every fixture inspection is moved out of the window, then these are added back
    await db.execute("update inspection set inspection_date = inspection_date - 3650")
    dates = {
        SCOOTERS: [(1, "routine"), (-3, "routine")],  # future, and a real one before it
        WIRED: [(5, "routine")],  # only the future one
        MED_MIX: [(-9, "routine"), (-2, "other")],  # listed by its routine one
        OLD_FIFTH: [(0, "routine")],  # today counts
        ZOUAVE: [(-3, "routine")],  # NEW, same day as SCOOTERS and SEVEN_ELEVEN
        SEVEN_ELEVEN: [(-3, "routine")],
    }
    ids = {b: await pid(db, b) for b in dates}
    for b, added in dates.items():
        for i, (days, kind) in enumerate(added):
            await db.execute(
                "insert into inspection (establishment_id, source_id, source_inspection_id, "
                "inspection_date, inspection_type, raw_record_ids) "
                "select e.id, i.source_id, $2, $3, $4, '{}' "
                "from establishment e join lateral (select source_id from inspection "
                "where establishment_id = e.id limit 1) i on true where e.public_id = $1",
                ids[b],
                f"feed-{b}-{i}",
                today + timedelta(days=days),
                kind,
            )
        await db.execute(
            "update establishment set last_seen_at = $2 where public_id = $1",
            ids[b],
            datetime.combine(today + timedelta(days=max(d for d, _ in added)), time(), UTC),
        )

    feed = (await api.get("/v1/feeds")).json()["data"]["recently_inspected"]
    rated = sorted([ids[SCOOTERS], ids[SEVEN_ELEVEN]])
    assert ids_of(feed) == [ids[OLD_FIFTH], *rated, ids[ZOUAVE], ids[MED_MIX]]
    shown = {x["id"]: x["last_inspection_date"] for x in feed}
    assert shown[ids[SCOOTERS]] == str(today - timedelta(days=3))
    assert shown[ids[MED_MIX]] == str(today - timedelta(days=2))

    two = (await api.get("/v1/feeds", params={"limit": 2})).json()["data"]["recently_inspected"]
    assert ids_of(two) == ids_of(feed)[:2]


async def test_closures_skip_future_dates(api, db):
    today = await db.fetchval("select (now() at time zone 'America/Los_Angeles')::date")
    await db.execute("update inspection set closed_business = false")
    ids = {b: await pid(db, b) for b in (SCOOTERS, WIRED)}
    for b, days in ((SCOOTERS, -3), (WIRED, 5)):
        await db.execute(
            "update inspection set closed_business = true, inspection_date = $2 where id = "
            "(select i.id from inspection i join establishment e on e.id = i.establishment_id "
            "where e.public_id = $1 limit 1)",
            ids[b],
            today + timedelta(days=days),
        )
    d = (await api.get("/v1/feeds")).json()["data"]
    assert ids_of(d["recent_closures"]) == [ids[SCOOTERS]]
    assert d["counts"]["closures_30d"] == 1


async def test_facets(api):
    d = (await api.get("/v1/facets", params={"jurisdiction": "us-wa-king"})).json()["data"]
    assert d["tier"] == {"A": 3, "B": 1, "D": 1, "NEW": 1}
    assert sum(d["type"].values()) == 6 and d["type"]["food_truck"] == 1
    assert d["city_top"] == {"Seattle": 5, "Lake Forest Park": 1}
    assert sum(d["native"].values()) == 6


async def test_status(api):
    r = await api.get("/v1/status")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    body = r.json()
    by_slug = {s["slug"]: s for s in body["sources"]}
    s = by_slug["us-wa-king-socrata-r878"]
    assert s["jurisdiction"] == "us-wa-king" and s["last_run"]["status"] == "success"
    # The legacy history hasn't run in this fixture, so it shows as never ingested
    assert by_slug["us-wa-king-socrata-vbyt"]["last_run"] is None and body["ok"] is False
    assert isinstance(body["ok"], bool)
