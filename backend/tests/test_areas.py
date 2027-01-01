"""Area boundaries: loading outlines from ArcGIS, search, GeoJSON outlines and the grid."""

import httpx
import pytest
from conftest import pid

from klybite.api import areas
from klybite.ingest import boundaries
from klybite.ingest.boundaries import ArcGis, bbox, slug

SCOOTERS = "PFE-PR-3126760"  # D, Seattle 98107
SEVEN_ELEVEN = "PFE-PR-3126716"  # A, Seattle 98107
WIRED = "PFE-PR-3131885"  # A, Lake Forest Park


def square(w, s, e, n):
    return {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}


def feature(geometry, **props):
    return {"type": "Feature", "geometry": geometry, "properties": props}


COUNTY = square(-122.5, 47.0, -121.5, 48.0)
LAYERS = {
    "State_County": [feature(COUNTY, GEOID="53033", BASENAME="King", NAME="King County")],
    "MapServer/10": [
        feature(square(-122.45, 47.5, -122.2, 47.75), GEOID="5363000", BASENAME="Seattle"),
        # Mostly across the county line, but enough inside to keep
        feature(square(-122.3, 47.9, -122.1, 48.05), GEOID="5307380", BASENAME="Bothell"),
        # Only a sliver inside: dropped
        feature(square(-122.6, 46.9, -122.49, 47.01), GEOID="5370000", BASENAME="Tacoma"),
    ],
    "MapServer/11": [
        feature(square(-122.36, 47.49, -122.33, 47.5), GEOID="5378225", BASENAME="White Center")
    ],
    "MapServer/3": [feature(square(-122.4, 47.66, -122.36, 47.69), GEOID="98107", ZCTA5="98107")],
    "nma_nhoods_sub": [
        feature(square(-122.41, 47.66, -122.37, 47.69), S_HOOD="Ballard", L_HOOD="Ballard"),
        feature(
            square(-122.37, 47.66, -122.33, 47.69), S_HOOD="Mid-Beacon Hill", L_HOOD="Beacon Hill"
        ),
    ],
}  # fmt: skip


def respond(layers, request: httpx.Request) -> httpx.Response:
    for part, feats in layers.items():
        if part in str(request.url):
            return httpx.Response(200, json={"type": "FeatureCollection", "features": feats})
    return httpx.Response(404)


def fake(layers=None, calls=None):
    layers = LAYERS if layers is None else layers

    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request.url)
        return respond(layers, request)

    return ArcGis(httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda s: None)


def test_slug_and_bbox():
    assert slug("Federal Way") == "federal-way"
    assert slug("Mid-Beacon Hill") == "mid-beacon-hill"
    assert slug("SeaTac") == "seatac"
    assert bbox(COUNTY) == (-122.5, 47.0, -121.5, 48.0)
    multi = {"type": "MultiPolygon", "coordinates": [COUNTY["coordinates"], [[[-120, 46]]]]}
    assert bbox(multi) == (-122.5, 46, -120, 48.0)


def test_fetch_asks_near_the_county_and_reads_every_layer():
    calls = []
    found = boundaries.fetch("us-wa-king", fake(calls=calls))
    assert [f.kind for f in found][:1] == ["county"]
    assert {f.kind for f in found} == {"county", "city", "cdp", "zip", "neighborhood"}
    city_call = next(u for u in calls if "MapServer/10" in str(u))
    assert city_call.params["geometry"] == "-122.500000,47.000000,-121.500000,48.000000"
    assert city_call.params["where"] == "STATE = '53'"
    hood_call = next(u for u in calls if "nma_nhoods_sub" in str(u))
    assert "geometry" not in hood_call.params
    hood = next(f for f in found if f.key == "mid-beacon-hill")
    assert (hood.name, hood.district) == ("Mid-Beacon Hill", "Beacon Hill")


WEST, EAST = square(-113.0, 42.0, -112.0, 43.0), square(-112.0, 42.0, -111.0, 43.0)
DISTRICT = {  # two counties side by side, looked after by one health district
    "State_County": [
        feature(WEST, GEOID="16005", BASENAME="Bannock", NAME="Bannock County"),
        feature(EAST, GEOID="16007", BASENAME="Bear Lake", NAME="Bear Lake County"),
    ],
    "MapServer/10": [
        # Half in each county, so it's inside neither one alone as much as in both
        feature(square(-112.1, 42.4, -111.9, 42.5), GEOID="1600001", BASENAME="Middleton")
    ],
    "MapServer/11": [
        feature(square(-111.5, 42.1, -111.4, 42.2), GEOID="1600002", BASENAME="Fish Haven")
    ],
    "MapServer/3": [feature(square(-112.9, 42.1, -112.8, 42.2), GEOID="83201", ZCTA5="83201")],
}


@pytest.fixture
def district(monkeypatch):
    monkeypatch.setitem(boundaries.JURISDICTIONS, "us-id-southeastern", ("16", ("005", "007"), ()))
    return "us-id-southeastern"


def test_a_district_asks_for_each_county_and_needs_them_all(district):
    calls = []
    found = boundaries.fetch(district, fake(DISTRICT, calls))
    assert [f.name for f in found if f.kind == "county"] == ["Bannock County", "Bear Lake County"]
    assert calls[0].params["where"] == "GEOID in ('16005', '16007')"
    city_call = next(u for u in calls if "MapServer/10" in str(u))
    assert city_call.params["geometry"] == "-113.000000,42.000000,-111.000000,43.000000"
    one = DISTRICT | {"State_County": DISTRICT["State_County"][:1]}
    with pytest.raises(ValueError, match="expected 2 county outlines, got 1"):
        boundaries.fetch(district, fake(one))


def test_fetch_refuses_empty_or_geometryless_layers():
    with pytest.raises(ValueError, match="no features"):
        boundaries.fetch("us-wa-king", fake(LAYERS | {"MapServer/3": []}))
    nulls = [feature(None, GEOID="98107", ZCTA5="98107")]
    with pytest.raises(ValueError, match="no geometry"):
        boundaries.fetch("us-wa-king", fake(LAYERS | {"MapServer/3": nulls}))


def test_fetch_retries_then_raises_on_arcgis_errors():
    def handler(request):
        return httpx.Response(200, json={"error": {"code": 400, "message": "nope"}})

    client = ArcGis(httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda s: None)
    with pytest.raises(httpx.HTTPError):
        boundaries.fetch("us-wa-king", client)


def test_fetch_pages_past_the_transfer_limit():
    pages = {
        "0": {"features": LAYERS["MapServer/3"], "exceededTransferLimit": True},
        "1": {
            "features": [feature(square(-122.3, 47.6, -122.2, 47.7), GEOID="98112", ZCTA5="98112")]
        },
    }

    def handler(request):
        if "MapServer/3" in str(request.url):
            body = pages[request.url.params["resultOffset"]]
            return httpx.Response(200, json={"type": "FeatureCollection", **body})
        return respond(LAYERS, request)

    client = ArcGis(httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda s: None)
    zips = [f.key for f in boundaries.fetch("us-wa-king", client) if f.kind == "zip"]
    assert zips == ["98107", "98112"]


@pytest.fixture
async def loaded(db):
    first = await boundaries.load(db, "us-wa-king", fake())
    return first


@pytest.mark.anyio
async def test_store_keeps_overlapping_areas_and_is_idempotent(loaded, db):
    assert loaded["areas"] == {"cdp": 1, "city": 2, "county": 1, "neighborhood": 2, "zip": 1}
    assert loaded["area_rows_written"] == 7 + 1  # seven outlines and the county on jurisdiction
    keys = await db.fetch("select kind, key from area_boundary where kind = 'city' order by key")
    assert [r["key"] for r in keys] == ["bothell", "seattle"]
    assert await db.fetchval(
        "select boundary is not null from jurisdiction where slug = 'us-wa-king'"
    )

    again = await boundaries.load(db, "us-wa-king", fake())
    assert again["area_rows_written"] == 0 and again["area_rows_removed"] == 0

    gone = await boundaries.load(db, "us-wa-king", fake(LAYERS | {"MapServer/11": [
        feature(square(-122.2, 47.4, -122.1, 47.5), GEOID="5323795", BASENAME="Fairwood")
    ]}))  # fmt: skip
    assert gone["area_rows_written"] == 1 and gone["area_rows_removed"] == 1
    cdps = await db.fetch("select key from area_boundary where kind = 'cdp'")
    assert [r["key"] for r in cdps] == ["fairwood"]


@pytest.mark.anyio
async def test_a_district_keeps_every_county_and_its_boundary_is_all_of_them(district, db):
    first = await boundaries.load(db, district, fake(DISTRICT))
    assert first["areas"] == {"cdp": 1, "city": 1, "county": 2, "zip": 1}
    box = await db.fetchval(
        "select box2d(boundary::geometry)::text from jurisdiction where slug = $1", district
    )
    assert box == "BOX(-113 42,-111 43)"
    again = await boundaries.load(db, district, fake(DISTRICT))
    assert again["area_rows_written"] == 0 and again["area_rows_removed"] == 0


@pytest.mark.anyio
async def test_a_county_of_a_district_only_has_the_places_inside_it(district, db):
    await boundaries.load(db, district, fake(DISTRICT))
    await db.execute(
        """
        insert into establishment (public_id, jurisdiction_id, name, name_normalized,
          country_code, geom)
        select p.name, j.id, p.name, p.name, 'US',
          st_setsrid(st_makepoint(p.lng, 42.5), 4326)::geography
        from jurisdiction j, (values ('West Diner', -112.5), ('East Diner', -111.5),
                                     ('No Pin Diner', null)) as p(name, lng)
        where j.slug = $1
        """,
        district,
    )
    rows = await db.fetch(
        f"""
        select b.key, array_agg(e.name order by e.name) as places
        from area_boundary b join establishment e on {areas.members("b")}
        where b.kind = 'county' group by b.key order by b.key
        """
    )
    assert [tuple(r) for r in rows] == [
        ("bannock", ["West Diner"]),
        ("bear-lake", ["East Diner"]),
    ]


@pytest.mark.anyio
async def test_every_county_we_collect_has_a_border_to_load(db):
    """A new county needs a line in `boundaries.JURISDICTIONS`."""
    slugs = await db.fetch(
        "select distinct j.slug from jurisdiction j join source s on s.jurisdiction_id = j.id"
    )
    assert {r["slug"] for r in slugs} <= boundaries.JURISDICTIONS.keys()


@pytest.mark.anyio
async def test_load_missing_only_fetches_counties_without_a_border(loaded, db, monkeypatch):
    asked = []

    async def load(conn, slug, client):
        asked.append(slug)
        if slug == "us-wa-kitsap":
            raise httpx.HTTPError("site down")
        return {"areas": {"county": 1}}

    monkeypatch.setattr(boundaries, "load", load)
    done = await boundaries.load_missing(db)
    assert "us-wa-king" not in asked and "us-wa-thurston" in asked
    assert done["us-wa-kitsap"] == "failed: site down"  # and the ones after it still load
    assert done["us-wa-thurston"] == {"county": 1}


async def pin(db, business_id, lat, lng):
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint($3, $2), 4326)::geography "
        "where public_id = $1",
        await pid(db, business_id),
        lat,
        lng,
    )


@pytest.fixture
async def mapped(api, db, loaded):
    await pin(db, SCOOTERS, 47.67, -122.39)  # Ballard, Seattle
    await pin(db, SEVEN_ELEVEN, 47.6702, -122.3898)  # next door
    await pin(db, WIRED, 47.30, -121.80)  # in the county, outside every city
    return api


@pytest.mark.anyio
async def test_search(mapped):
    r = await mapped.get("/v1/areas", params={"q": "sea", "jurisdiction": "us-wa-king"})
    assert r.status_code == 200
    first = r.json()["data"][0]
    assert (first["kind"], first["key"], first["name"]) == ("city", "seattle", "Seattle")
    assert first["bbox"] == [-122.45, 47.5, -122.2, 47.75]
    assert -122.45 < first["center"]["lng"] < -122.2

    hood = (await mapped.get("/v1/areas", params={"q": "beacon"})).json()["data"]
    assert [(h["kind"], h["district"]) for h in hood] == [("neighborhood", "Beacon Hill")]
    z = (await mapped.get("/v1/areas", params={"q": "981", "kind": "zip"})).json()["data"]
    assert [x["key"] for x in z] == ["98107"]
    assert (await mapped.get("/v1/areas", params={"q": "%"})).json()["data"] == []
    assert (
        await mapped.get("/v1/areas", params={"q": "x", "jurisdiction": "no"})
    ).status_code == 404


@pytest.mark.anyio
async def test_boundary_feature(mapped):
    r = await mapped.get("/v1/areas/city/Seattle/boundary")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/geo+json"
    assert r.headers["cache-control"].startswith("public")
    f = r.json()
    assert f["type"] == "Feature" and f["id"] == "city:seattle"
    assert f["geometry"]["type"] == "MultiPolygon"
    assert f["bbox"] == [-122.45, 47.5, -122.2, 47.75]
    p = f["properties"]
    assert (p["source"], p["source_id"], p["vintage"]) == ("census-tiger", "5363000", "ACS2025")
    assert p["places"] == 2 and p["rated"] == 2
    assert p["avg_metric"] is None  # fewer than three rated places
    assert p["tier_counts"]["A"] == 1 and p["tier_counts"]["D"] == 1
    assert "U.S. Census Bureau" in f["meta"]["attribution"]

    zip_ = (await mapped.get("/v1/areas/zip/98107/boundary")).json()["properties"]
    assert zip_["places"] == 2  # by address
    assert (await mapped.get("/v1/areas/city/tacoma/boundary")).status_code == 404


@pytest.mark.anyio
async def test_boundaries_collection(mapped, db):
    r = await mapped.get(
        "/v1/boundaries", params={"jurisdiction": "us-wa-king", "kind": "neighborhood"}
    )
    body = r.json()
    assert body["type"] == "FeatureCollection"
    assert [f["properties"]["key"] for f in body["features"]] == ["ballard", "mid-beacon-hill"]
    assert [f["properties"]["places"] for f in body["features"]] == [2, 0]
    assert "City of Seattle GIS" in body["meta"]["attribution"]
    county = await mapped.get(
        "/v1/boundaries", params={"jurisdiction": "us-wa-king", "kind": "county"}
    )
    total = await db.fetchval("select count(*) from establishment where status = 'active'")
    assert county.json()["features"][0]["properties"]["places"] == total


@pytest.mark.anyio
async def test_a_new_border_shows_right_after_it_loads(mapped, db):
    """An empty answer must not be kept, or the border stays hidden once it's there."""
    border = {"jurisdiction": "us-wa-king", "kind": "county"}
    await db.execute("update area_boundary set kind = 'city' where kind = 'county'")
    before = await mapped.get("/v1/boundaries", params=border)
    assert before.json()["features"] == []
    assert before.headers["cache-control"] == "no-store"

    await db.execute("update area_boundary set kind = 'county' where key = 'king'")
    after = await mapped.get("/v1/boundaries", params=border)
    assert [f["id"] for f in after.json()["features"]] == ["county:king"]
    assert after.headers["cache-control"].startswith("public")


@pytest.mark.anyio
async def test_a_county_in_progress_is_only_an_outline(mapped, db):
    """The map can say a county is coming. Its places and counts stay hidden until it's live."""
    url = "/v1/boundaries/in-progress"
    assert (await mapped.get(url)).json()["features"] == []  # King is live

    await db.execute("update source set active = false")
    r = await mapped.get(url)
    assert r.headers["content-type"] == "application/geo+json"
    (county,) = r.json()["features"]  # and none of its cities
    assert county["id"] == "county:king" and county["geometry"]["type"] == "MultiPolygon"
    assert county["properties"]["jurisdiction"] == "us-wa-king"
    assert not {"places", "rated", "avg_metric", "tier_counts"} & county["properties"].keys()
    assert "U.S. Census Bureau" in r.json()["meta"]["attribution"]


@pytest.mark.anyio
async def test_area_stats_use_the_outline(mapped):
    a = (await mapped.get("/v1/areas/neighborhood/ballard")).json()["data"]
    assert (a["kind"], a["key"], a["name"], a["basis"]) == (
        "neighborhood",
        "ballard",
        "Ballard",
        "boundary",
    )
    assert a["places"] == 2 and a["has_boundary"]
    city = (await mapped.get("/v1/areas/city/seattle")).json()["data"]
    assert (city["basis"], city["places"]) == ("boundary", 2)
    lfp = (await mapped.get("/v1/areas/city/lake-forest-park")).json()["data"]
    assert lfp["basis"] == "address"  # no outline in the fake layers
    assert (await mapped.get("/v1/areas/cdp/white-center")).status_code == 404  # empty


@pytest.mark.anyio
async def test_grid(mapped):
    r = await mapped.get("/v1/grid", params={"jurisdiction": "us-wa-king", "cell": 5000})
    assert r.status_code == 200 and r.headers["content-type"] == "application/geo+json"
    body = r.json()
    assert body["meta"]["cell_m"] == 5000
    places = sorted(f["properties"]["places"] for f in body["features"])
    assert places == [1, 2]  # Ballard's two pins share a hexagon
    assert all(f["geometry"]["type"] == "Polygon" for f in body["features"])
    # Each pin lands in the hexagon around it, not a neighbor
    for f in body["features"]:
        ring = f["geometry"]["coordinates"][0]
        lng, lat = (-121.80, 47.30) if f["properties"]["places"] == 1 else (-122.39, 47.67)
        assert min(x for x, _ in ring) < lng < max(x for x, _ in ring)
        assert min(y for _, y in ring) < lat < max(y for _, y in ring)
    bad = await mapped.get("/v1/grid", params={"jurisdiction": "us-wa-king", "cell": 3})
    assert bad.status_code == 422
