"""Read API against a database loaded from the King fixtures."""

import pytest
from conftest import pid

pytestmark = pytest.mark.anyio
SCOOTERS = "PFE-PR-3126760"


async def test_place_detail(api, db):
    p = await pid(db, SCOOTERS)
    r = await api.get(f"/v1/places/{p}")
    assert r.status_code == 200
    body = r.json()
    d = body["data"]
    assert d["id"] == p and d["display_name"] == "Scooter's Burgers"
    assert d["klybite"] == {"tier": "D", "percentile": 20}
    assert d["native"] == {"label": "Needs To Improve", "rank": 4}
    assert d["native_rating"]["value"] == "Needs To Improve"
    assert d["native_rating"]["reproduced"] == "Needs To Improve"
    k = d["klybite_rating"]
    assert (k["tier"], k["metric"], k["override_reason"]) == ("D", 16.25, "recent_closure")
    assert d["trend"]["direction"] in {"improving", "steady", "declining", "not_enough_data"}
    assert d["trend"]["history"][-1]["tier"] == "D"
    assert d["counts"]["closures"] >= 1
    first, last = await db.fetchrow(
        "select min(i.inspection_date), max(i.inspection_date) from inspection i "
        "join establishment e on e.id = i.establishment_id where e.public_id = $1",
        p,
    )
    assert d["first_inspection_date"] == first.isoformat()
    assert d["last_inspection_date"] == last.isoformat()
    assert d["address"]["city"] == d["address"]["city"].title()
    # No coordinates yet, so no directions links
    assert d["location"] is None and d["links"]["google_maps"] is None
    assert d["links"]["share"] == f"https://klybite.com/r/{p}"
    assert d["links"]["official"].startswith("https://kingcounty.gov/")
    assert d["source"]["slug"] == "us-wa-king-socrata-r878"
    assert body["meta"]["method_version"] == "kly-wa-v3"
    assert "King County" in body["meta"]["attribution"]
    assert "max-age" in r.headers["cache-control"]
    # Any longer and someone who comes back the next day sees yesterday's map
    assert "stale-while-revalidate=3600" in r.headers["cache-control"]


async def test_summary_and_alias(api, db):
    p = await pid(db, SCOOTERS)
    eid = await db.fetchval("select id from establishment where public_id = $1", p)
    await db.execute(
        "insert into establishment_alias (public_id, establishment_id, reason) "
        "values ('kOLDID00', $1, 'merge')",
        eid,
    )
    r = await api.get("/v1/places/kOLDID00/summary")
    assert r.status_code == 200
    assert r.json()["data"]["id"] == p  # old ids resolve to the current one


async def test_unknown_place_is_problem_json(api):
    r = await api.get("/v1/places/knope/summary")
    assert r.status_code == 404
    assert r.headers["content-type"] == "application/problem+json"
    assert r.json()["status"] == 404 and r.json()["title"] == "Not Found"


async def test_inspections_page_with_cursor(api, db):
    p = await pid(db, SCOOTERS)
    first = (await api.get(f"/v1/places/{p}/inspections", params={"limit": 2})).json()
    assert len(first["data"]) == 2 and first["next_cursor"]
    seen = [i["id"] for i in first["data"]]
    cursor = first["next_cursor"]
    while cursor:
        page = (
            await api.get(f"/v1/places/{p}/inspections", params={"limit": 2, "cursor": cursor})
        ).json()
        seen += [i["id"] for i in page["data"]]
        cursor = page["next_cursor"]
    total = await db.fetchval(
        "select count(*) from inspection i join establishment e on e.id = i.establishment_id "
        "where e.public_id = $1",
        p,
    )
    assert len(seen) == len(set(seen)) == total

    everything = (await api.get(f"/v1/places/{p}/inspections", params={"limit": 100})).json()
    dates = [i["date"] for i in everything["data"]]
    assert dates == sorted(dates, reverse=True) and everything["next_cursor"] is None
    one = next(i for i in everything["data"] if i["id"] == "PFE-DARL1OPPK")
    texts = [v["original_text"] for v in one["violations"]]
    assert any(t.startswith("Raw meats") for t in texts)  # code prefix removed
    sev = [v["severity"] for v in one["violations"]]
    assert sev == sorted(sev, key=lambda s: s != "critical")  # critical first
    assert all(v["plain"] is None for v in one["violations"])  # nothing approved yet


async def test_bad_cursor(api, db):
    p = await pid(db, SCOOTERS)
    r = await api.get(f"/v1/places/{p}/inspections", params={"cursor": "nope"})
    assert r.status_code == 422


async def test_search(api):
    r = await api.get("/v1/search", params={"q": "scooters"})
    assert r.status_code == 200
    body = r.json()
    assert body["query"] == "scooters"
    assert body["data"][0]["display_name"] == "Scooter's Burgers"
    assert (await api.get("/v1/search", params={"q": "zzzzqqq"})).json()["data"] == []


async def found(api, q: str) -> list[str]:
    r = await api.get("/v1/search", params={"q": q})
    assert r.status_code == 200
    return [p["address"]["line1"] for p in r.json()["data"]]


async def test_search_by_name_and_street(api, db):
    """The same name on two streets, and only one of them on 320th."""
    rows = await db.fetch(
        "select id from establishment where status = 'active' order by public_id limit 3"
    )
    places = [
        ("MCDONALD'S #4119", "mcdonalds 4119", "2302 S 320TH ST", "FEDERAL WAY", "98003"),
        ("MCDONALD'S", "mcdonalds", "1236 W MEEKER ST", "KENT", "98032"),
        ("SOUTH 320TH TERIYAKI", "south 320th teriyaki", "9 A ST", "KENT", "98032"),
    ]
    for r, p in zip(rows, places, strict=True):
        await db.execute(
            "update establishment set name = $2, name_normalized = $3, address_line1 = $4, "
            "locality = $5, postal_code = $6 where id = $1",
            r["id"],
            *p,
        )
    ours, other = ["2302 S 320TH ST"], ["1236 W MEEKER ST"]
    for q in (
        "mcdonald's 320th",
        "McDonald\u2019s 320th",  # a phone's apostrophe
        "320th mcdonalds",
        "mcdonalds 320",
        "McDonald's South 320th Street",
        "mcdonalds on 320th",
        "mcdonalds federal way",
        "mcdonalds 98003",
        "McDonald's, 2302 S 320th St, Federal Way, WA 98003",
        "2302 south 320th street",
        "mcdonlds 320th",
    ):
        assert await found(api, q) == ours, q
    assert await found(api, "mcdonalds kent") == other
    assert set(await found(api, "mcdonalds")) == {*ours, *other}
    # No such place, so the ones with that name are the next best thing
    assert set(await found(api, "mcdonalds 999th")) == {*ours, *other}
    # A city alone is an area to browse, not a name
    assert await found(api, "federal way") == []


async def test_search_needs_both_coordinates(api):
    r = await api.get("/v1/search", params={"q": "burger", "lat": 47.6})
    assert r.status_code == 422
    assert r.headers["content-type"] == "application/problem+json"


async def test_search_distance(api, db):
    p = await pid(db, SCOOTERS)
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint(-122.3, 47.6), 4326) "
        "where public_id = $1",
        p,
    )
    r = await api.get("/v1/search", params={"q": "scooters", "lat": 47.6, "lng": -122.3})
    hit = r.json()["data"][0]
    assert hit["distance_m"] == 0
    assert hit["location"] == {"lat": 47.6, "lng": -122.3, "source": None}


async def test_pins(api, db):
    p = await pid(db, SCOOTERS)
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint(-122.3123456, 47.6123456), 4326) "
        "where public_id = $1",
        p,
    )
    r = await api.get("/v1/pins/us-wa-king")
    assert r.status_code == 200
    body = r.json()
    assert body["fields"][:7] == ["id", "lat", "lng", "tier", "native_rank", "flags", "type"]
    assert body["fields"][7:] == ["jurisdiction", "native_label"]
    assert body["count"] == 1  # only places with coordinates
    row = body["rows"][0]
    assert row[:5] == [p, 47.61235, -122.31235, "D", 4]
    assert row[5] & 2 == 0  # not permanently closed
    assert row[7:] == ["us-wa-king", None]  # its label has a rank
    assert "Public Health" in body["attribution"] and "Census" in body["attribution"]
    assert (await api.get("/v1/pins/us-xx-nowhere")).status_code == 404


async def test_jurisdictions(api):
    r = await api.get("/v1/jurisdictions")
    assert r.status_code == 200
    j = next(x for x in r.json()["data"] if x["slug"] == "us-wa-king")
    assert j["places"] == 6 and j["rated_places"] == 5
    assert j["rating_system"]["code"] == "us-wa-king-placard"
    assert [lb["rank"] for lb in j["rating_system"]["labels"]][:4] == [1, 2, 3, 4]
    assert j["strictness"]["window"] == "24 months"
    assert j["sources"][0]["last_success_at"] is not None
    assert j["sources"][0]["short_history"] is False


async def test_openapi_lists_routes(api):
    paths = (await api.get("/openapi.json")).json()["paths"]
    for path in [
        "/v1/jurisdictions",
        "/v1/places/{pid}",
        "/v1/places/{pid}/summary",
        "/v1/places/{pid}/inspections",
        "/v1/search",
        "/v1/pins/{jurisdiction}",
    ]:
        assert path in paths
