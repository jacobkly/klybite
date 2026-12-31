"""Geocoding: provider parsing, the provider chain, cache use and what gets mapped."""

import re
import uuid
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from test_ingest_db import TODAY, all_rows, fake_client

from klybite.ingest.geocode import (
    Address,
    Census,
    KingAddressPoints,
    KingParcels,
    Place,
    geocode,
    parse_census,
)
from klybite.ingest.run import run_king

CENSUS_TEXT = (
    '"1","12325 30TH AVE NE, SEATTLE, WA, 98125","Match","Exact",'
    '"12325 30TH AVE NE, SEATTLE, WA, 98125","-122.296440182915,47.717898624107","186576585","L"\n'
    '"2","24220 PACIFIC HWY S, KENT, WA, 98032","No_Match"\n'
    '"3","1 MAIN ST, SEATTLE, WA, 98101","Tie"\n'
)


def test_parse_census():
    hits = parse_census(CENSUS_TEXT)
    assert hits["1"].quality == "exact"
    assert (hits["1"].lat, hits["1"].lng) == (47.717898624107, -122.296440182915)
    assert hits["2"].quality == "no_match" and hits["2"].lat is None
    assert hits["3"].quality == "tie" and hits["3"].lat is None


def test_address_key_ignores_case_and_spacing():
    a = Address("12325  30th Ave NE", "Seattle", "WA", "98125")
    b = Address("12325 30TH AVE NE ", "SEATTLE", "WA", "98125")
    assert a.key == b.key
    assert a.normalized == "12325 30TH AVE NE, SEATTLE, WA, 98125"
    assert a.house_number == "12325"
    assert Address("PIKE PLACE MARKET", "SEATTLE", "WA", "98101").house_number is None


class FakeCensus(Census):
    """Matches every address except ones containing NOWHERE."""

    def __init__(self):
        self.asked: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = request.content.decode()
            lines = [ln for ln in body.splitlines() if ln.count(",") >= 4]
            out = []
            for i, ln in enumerate(lines):
                rid, street = ln.split(",")[0], ln.split(",")[1]
                self.asked.append(street)
                if "NOWHERE" in street:
                    out.append(f'"{rid}","x","No_Match"')
                else:
                    out.append(f'"{rid}","x","Match","Exact","x","-122.{i:04d},47.{i:04d}","1","L"')
            return httpx.Response(200, text="\n".join(out))

        super().__init__(client=httpx.Client(transport=httpx.MockTransport(handler)))


def kc_handler(points: dict[str, list[dict]], parcels: dict[str, tuple], page: int = 1000):
    """A fake King County feature service. Records every request in .calls."""
    calls: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        q = {k: v[0] for k, v in parse_qs(urlparse(str(request.url)).query).items()}
        calls.append(q)
        pins = re.findall(r"'(\d{10})'", q["where"])
        if "ADDRESS_POINT" in request.url.path:
            feats = [{"attributes": {"PIN": p, **a}} for p in pins for a in points.get(p, [])]
        else:
            feats = [
                {"attributes": {"PIN": p}, "centroid": {"x": parcels[p][1], "y": parcels[p][0]}}
                for p in pins
                if p in parcels
            ]
        off = int(q.get("resultOffset", 0))
        body = {"features": feats[off : off + page]}
        if off + page < len(feats):
            body["exceededTransferLimit"] = True
        return httpx.Response(200, json=body)

    return handler, calls


def kc(cls, points=None, parcels=None, page=1000):
    handler, calls = kc_handler(points or {}, parcels or {}, page)
    prov = cls(client=httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda s: None)
    prov.calls = calls
    return prov


def place(line1: str, parcel: str | None) -> Place:
    return Place(uuid.uuid4(), Address(line1, "SEATTLE", "WA", "98101"), parcel)


def test_address_points_match_house_number_and_prefer_primary():
    prov = kc(
        KingAddressPoints,
        points={
            "1868901670": [
                {"ADDR_HN": "2611", "PRIM_ADDR": 1, "LAT": 47.1, "LON": -122.1},
                {"ADDR_HN": "2615", "PRIM_ADDR": 0, "LAT": 47.2, "LON": -122.2},
                {"ADDR_HN": "2615", "PRIM_ADDR": 1, "LAT": 47.3, "LON": -122.3},
            ]
        },
    )
    a, b = place("2615 NE 65TH ST", "1868901670"), place("9999 NE 65TH ST", "1868901670")
    hits = prov.lookup([("a", a), ("b", b)])
    assert (hits["a"].lat, hits["a"].quality) == (47.3, "address_point")
    assert hits["b"].lat is None
    assert prov.key(place("NO NUMBER ST", "1868901670")) is None
    assert prov.key(place("1 MAIN ST", None)) is None
    assert prov.key(place("1 MAIN ST", "12-34")) is None  # not a King PIN


def test_king_queries_follow_pages():
    pts = {"1868901670": [{"ADDR_HN": str(n), "LAT": 47.0, "LON": -122.0} for n in range(5)]}
    prov = kc(KingAddressPoints, points=pts, page=2)
    hits = prov.lookup([("a", place("4 X ST", "1868901670"))])
    assert hits["a"].lat == 47.0
    assert [c["resultOffset"] for c in prov.calls] == ["0", "2", "4"]


def test_parcel_centroid():
    prov = kc(KingParcels, parcels={"1868901670": (47.67, -122.29)})
    hits = prov.lookup([("a", place("X", "1868901670")), ("b", place("X", "9206000005"))])
    assert (hits["a"].lat, hits["a"].lng, hits["a"].quality) == (47.67, -122.29, "parcel_centroid")
    assert hits["b"].lat is None
    assert prov.calls[0]["outSR"] == "4326" and prov.calls[0]["returnCentroid"] == "true"


def chain(census=None):
    return [
        kc(
            KingAddressPoints,
            points={
                "9206000005": [{"ADDR_HN": "8507", "PRIM_ADDR": 1, "LAT": 47.69, "LON": -122.32}]
            },
        ),
        census or FakeCensus(),
        kc(KingParcels, parcels={"1868901670": (47.675, -122.298)}),
    ]


@pytest.mark.anyio
async def test_geocode_chain_maps_and_caches(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    trucks = await db.fetchval(
        "select count(*) from establishment where establishment_type = 'food_truck'"
    )
    first = await geocode(db, providers=chain())
    assert first["not_mapped_mobile"] == trucks >= 1
    assert first["mapped"] == first["fixed_location"] == 6 - trucks
    assert first["missing"] == 0
    assert first["by_provider"] == {"kc_address_point": 1, "census": 5 - trucks}
    assert (
        await db.fetchval(
            "select count(*) from establishment where establishment_type = 'food_truck' "
            "and geom is not null"
        )
        == 0
    )
    lat = await db.fetchval(
        "select st_y(geom::geometry) from establishment where address_line1 = '8507 5TH AVE NE'"
    )
    assert lat == 47.69  # on the building, not on the street

    # A second pass answers from the cache and changes nothing
    providers = chain()
    again = await geocode(db, providers=providers)
    assert again["updated"] == 0 and set(again["asked"].values()) == {0}
    assert providers[0].calls == [] and providers[1].asked == []

    # Census can't find the new address, so the parcel centroid is used
    eid = await db.fetchval("select id from establishment where address_line1 = '2615 NE 65TH ST'")
    await db.execute("update establishment set address_line1 = 'NOWHERE ST' where id = $1", eid)
    census = FakeCensus()
    moved = await geocode(db, providers=chain(census))
    assert census.asked == ["NOWHERE ST"] and moved["updated"] == 1
    row = await db.fetchrow(
        "select geocode_source, geocode_quality, st_y(geom::geometry) as lat "
        "from establishment where id = $1",
        eid,
    )
    assert tuple(row) == ("kc_parcel", "parcel_centroid", 47.675)

    # Unmatched answers are cached too, so they aren't asked again right away
    census = FakeCensus()
    assert (await geocode(db, providers=chain(census)))["updated"] == 0
    assert census.asked == []


@pytest.mark.anyio
async def test_geocode_drops_a_pin_nobody_can_find(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    await geocode(db, providers=[FakeCensus()])
    eid = await db.fetchval(
        "select id from establishment where geom is not null order by public_id limit 1"
    )
    await db.execute("update establishment set address_line1 = 'NOWHERE ST' where id = $1", eid)
    await geocode(db, providers=[FakeCensus()])
    row = await db.fetchrow(
        "select geom is null as gone, geocode_source from establishment where id = $1", eid
    )
    assert tuple(row) == (True, None)  # hide, don't guess


@pytest.mark.anyio
async def test_geocode_leaves_source_coordinates_alone(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    eid = await db.fetchval(
        "select id from establishment where establishment_type <> 'food_truck' limit 1"
    )
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint(-122.1, 47.1), 4326), "
        "geocode_source = 'source' where id = $1",
        eid,
    )
    await geocode(db, providers=chain())
    lng = await db.fetchval("select st_x(geom::geometry) from establishment where id = $1", eid)
    assert lng == -122.1


async def county_border(db, west: float, east: float) -> None:
    await db.execute(
        """
        insert into area_boundary (jurisdiction_id, kind, key, name, source, source_url,
          source_id, vintage, attribution_text, geom)
        select id, 'county', 'king', 'King County', 'test', 'test', 'test', 'test', 'test',
          st_multi(st_makeenvelope($1, 46.5, $2, 48.5, 4326))
        from jurisdiction where slug = 'us-wa-king'
        on conflict (jurisdiction_id, kind, key) do update set geom = excluded.geom
        """,
        west,
        east,
    )


@pytest.mark.anyio
async def test_geocode_needs_the_county_when_there_is_no_city_or_zip(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    await db.execute("delete from area_boundary where kind = 'county'")
    vague, city_only = await db.fetch(
        "select id from establishment where establishment_type <> 'food_truck' "
        "order by public_id limit 2"
    )
    await db.execute(
        "update establishment set locality = null, postal_code = '' where id = $1", vague["id"]
    )
    await db.execute("update establishment set postal_code = null where id = $1", city_only["id"])

    async def mapped() -> tuple[bool, bool]:
        census = FakeCensus()  # puts everything around -122.0, 47.0
        await geocode(db, providers=[census])
        return tuple(
            [
                await db.fetchval("select geom is not null from establishment where id = $1", i)
                for i in (vague["id"], city_only["id"])
            ]
        )

    assert await mapped() == (False, True)  # no border to check against
    await county_border(db, -122.5, -121.5)
    assert await mapped() == (True, True)
    await county_border(db, -120.0, -119.0)  # the answer is in some other county
    assert await mapped() == (False, True)


class CensusByCity(Census):
    """Knows an address only by its city. `spots` is {city: (lng, lat)}, and no city is a tie."""

    def __init__(self, spots):
        self.asked = 0

        def handler(request: httpx.Request) -> httpx.Response:
            out = []
            for ln in request.content.decode().splitlines():
                if ln.count(",") != 4:
                    continue
                self.asked += 1
                rid, _, city, *_ = ln.split(",")
                at = spots.get(city)
                out.append(
                    f'"{rid}","x","Match","Exact","x","{at[0]},{at[1]}","1","L"'
                    if at
                    else f'"{rid}","x","{"No_Match" if city else "Tie"}"'
                )
            return httpx.Response(200, text="\n".join(out))

        super().__init__(client=httpx.Client(transport=httpx.MockTransport(handler)))


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("spots", "lng"),
    [
        ({"Northtown": (-122.1, 47.1)}, -122.1),
        ({"Northtown": (-122.1, 47.1), "Southtown": (-122.1005, 47.1)}, -122.1),  # one spot
        ({"Northtown": (-122.1, 47.1), "Southtown": (-122.3, 47.0)}, None),  # two towns have it
        ({"Northtown": (-122.1, 47.1), "Southtown": (-119.0, 47.0)}, -122.1),  # not this county
        ({}, None),
    ],
)
async def test_geocode_asks_city_by_city_when_the_address_has_none(db, tmp_path, spots, lng):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    await db.execute("delete from area_boundary")
    await county_border(db, -122.5, -121.5)
    await db.execute(
        """
        insert into area_boundary (jurisdiction_id, kind, key, name, source, source_url,
          source_id, vintage, attribution_text, geom)
        select jurisdiction_id, k, n, n, source, source_url, source_id, vintage,
          attribution_text, geom
        from area_boundary, (values ('city', 'Northtown'), ('cdp', 'Southtown')) t(k, n)
        """
    )
    eid = await db.fetchval(
        "update establishment set locality = null, postal_code = null "
        "where address_line1 = '2615 NE 65TH ST' returning id"
    )
    at = "select st_x(geom::geometry) from establishment where id = $1"
    await geocode(db, providers=[CensusByCity(spots)])
    first = await db.fetchval(at, eid)
    assert first == (pytest.approx(lng, abs=0.001) if lng else None)
    again = CensusByCity(spots)
    out = await geocode(db, providers=[again])
    assert (again.asked, out["updated"]) == (0, 0)  # every answer is cached
    assert await db.fetchval(at, eid) == first


@pytest.mark.anyio
async def test_geocode_falls_back_to_the_parcel_when_census_is_not_trusted(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    await county_border(db, -120.0, -119.0)
    eid = await db.fetchval(
        "update establishment set locality = null, postal_code = null "
        "where address_line1 = '2615 NE 65TH ST' returning id"
    )
    await geocode(db, providers=chain())
    source = await db.fetchval("select geocode_source from establishment where id = $1", eid)
    assert source == "kc_parcel"
