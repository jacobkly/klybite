"""A store whose county gives each counter its own permit: one row, its counters inside."""

import json

import pytest
from conftest import pid
from test_chains import rename

from klybite import chains
from klybite.stores import counter_name

OLD_FIFTH = "PFE-PR-3126712"  # A, 0 red points
ZOUAVE = "PFE-PR-3126713"  # NEW
SEVEN_ELEVEN = "PFE-PR-3126716"  # A, 3.33
SCOOTERS = "PFE-PR-3126760"  # D
WIRED = "PFE-PR-3131885"  # A, 0


@pytest.mark.parametrize(
    "store,published,want",
    [
        # Snohomish writes the counter alone
        ("SAFEWAY #458", "Deli", "Deli"),
        ("SAFEWAY #458", "MEAT", "Meat"),
        ("PCC COMMUNITY MARKETS", "Meat/Fish", "Meat/Fish"),
        ("LAKE CONNOR GROCERY", "Grocery", "Grocery"),
        ("QFC #869", "grocery", "Grocery"),
        # King writes the store's name in front of it, or after it
        ("SAFEWAY STORE #1600", "SAFEWAY #1600/BAKERY", "Bakery"),
        ("QFC  #827", "QFC #827 - DELI", "Deli"),
        ("SAFEWAY INC #1471", "SAFEWAY #1471 (BAKERY)", "Bakery"),
        ("FRED MEYER  INC #391", "FRED MEYER/MEAT", "Meat"),
        ("FRED MEYER #682", "FRED MEYER #682 GROCERY", "Grocery"),
        ("WINCO FOODS #43", "WINCO FOODS DELI", "Deli"),
        ("QFC #859", "QFC # 859 STARBUCKS", "Starbucks"),
        ("SAFEWAY INC #219", "STARBUCKS @ SAFEWAY #0219", "Starbucks"),
        ("SAFEWAY INC #1471", "STARBUCKS # 74730 @ SAFEWAY  #1471", "Starbucks # 74730"),
        ("TARGET STORE #T-681", "STARBUCKS/PIZZA HUT @ TARGET", "Starbucks/Pizza Hut"),
        ("KENTLAKE SR HS", "KENTLAKE HS/ FALCON'S NEST", "Falcon's Nest"),
        ("INTERLAKE HIGH SCHOOL", "INTERLAKE HS/BERNIE'S", "Bernie's"),
        (
            "FAIRMONT OLYMPIC HOTEL, SEATTLE",
            "OLYMPIC BAR- FAIRMONT OLYMPIC HOTEL",
            "Olympic Bar",
        ),
        # Only the store's own name, or nothing: there's no counter name to show
        ("SAFEWAY INC #555", "SAFEWAY STORE #555", None),
        ("QFC  #827", "QFC #827", None),
        ("ACES BBQ", "", None),
        ("ACES BBQ", None, None),
        # Not sure, so it stays the way the county wrote it
        ("PARAMOUNT THEATRE", "PARAMOUNT CLUB - BASEMENT", "Paramount Club - Basement"),
        ("Albertsons LLC", "Safeway #0233 | Deli", "Safeway #0233 | Deli"),
        ("T-MOBILE PARK", "Ballard Pizza (241)", "Ballard Pizza (241)"),
        ("EL CAMION", "EL CAMION #4", "El Camion #4"),
        ("TACO CORTES LLC", "TACO CORTES@835 S HENDERSON ST", "Taco Cortes @ 835 S Henderson St"),
    ],
)
def test_counter_name(store, published, want):
    assert counter_name(store, published) == want


async def counter(db, business_id, published, name="SAFEWAY #458", address="1 FIRST AVE"):
    await rename(db, business_id, name, address)
    await db.execute(
        "update establishment set postal_code = '98011', native_attributes = $2::jsonb "
        "where id = (select establishment_id from establishment_source_link "
        "where source_business_id = $1)",
        business_id,
        json.dumps({"program_identifier": published} if published else {}),
    )


@pytest.fixture
async def safeway(api, db):
    """One Safeway with a deli (A), a bakery (D) and a counter with no name (A). A second
    Safeway has one permit."""
    await counter(db, OLD_FIFTH, "SAFEWAY #458 - DELI")
    await counter(db, SCOOTERS, "Bakery")
    await counter(db, SEVEN_ELEVEN, None)
    await counter(db, WIRED, "SAFEWAY #900 - DELI", "SAFEWAY #900", "9 NINTH AVE")
    return {b: await pid(db, b) for b in (OLD_FIFTH, SCOOTERS, SEVEN_ELEVEN, WIRED, ZOUAVE)}


@pytest.mark.anyio
async def test_search_shows_a_store_once(api, safeway):
    data = (await api.get("/v1/search", params={"q": "safeway"})).json()["data"]
    assert len(data) == 2
    store, single = sorted(data, key=lambda x: -x["permits"])
    assert store["display_name"] == "Safeway #458" and store["permits"] == 3
    # Named counters by name, the ones without a name last
    assert [c["name"] for c in store["counters"]] == ["Bakery", "Deli", None]
    assert [c["id"] for c in store["counters"]] == [
        safeway[b] for b in (SCOOTERS, OLD_FIFTH, SEVEN_ELEVEN)
    ]
    assert [c["klybite"]["tier"] for c in store["counters"]] == ["D", "A", "A"]
    deli = store["counters"][1]
    assert deli["official_name"] == "SAFEWAY #458 - DELI"  # exactly as published
    assert deli["native"]["label"] is not None and deli["last_inspection_date"]
    # A store with one permit is a plain place
    assert single["id"] == safeway[WIRED]
    assert single["permits"] == 1 and single["counters"] == [] and single["counter"] is None


@pytest.mark.anyio
async def test_the_limit_counts_stores(api, safeway):
    data = (await api.get("/v1/search", params={"q": "safeway", "limit": 2})).json()["data"]
    assert {x["display_name"] for x in data} == {"Safeway #458", "Safeway #900"}


@pytest.mark.anyio
async def test_a_counter_page_lists_the_whole_store(api, safeway):
    d = (await api.get(f"/v1/places/{safeway[OLD_FIFTH]}")).json()["data"]
    assert d["counter"] == "Deli" and d["permits"] == 3
    assert [c["id"] for c in d["counters"]] == [
        safeway[b] for b in (SCOOTERS, OLD_FIFTH, SEVEN_ELEVEN)
    ]
    s = (await api.get(f"/v1/places/{safeway[OLD_FIFTH]}/summary")).json()["data"]
    assert s["counter"] == "Deli" and len(s["counters"]) == 3
    alone = (await api.get(f"/v1/places/{safeway[WIRED]}")).json()["data"]
    assert alone["counters"] == [] and alone["permits"] == 1


@pytest.mark.anyio
async def test_only_listed_permits_at_the_same_address_count(api, safeway, db):
    # The county drops the bakery, and the unnamed counter turns out to be next door
    await db.execute(
        "update establishment set status = 'unknown' where public_id = $1", safeway[SCOOTERS]
    )
    await db.execute(
        "update establishment set address_line1 = '3 FIRST AVE' where public_id = $1",
        safeway[SEVEN_ELEVEN],
    )
    for b in (OLD_FIFTH, SCOOTERS, SEVEN_ELEVEN):
        d = (await api.get(f"/v1/places/{safeway[b]}")).json()["data"]
        assert d["permits"] == 1 and d["counters"] == []


@pytest.mark.anyio
async def test_nearby_shows_a_store_once_and_never_its_own_counters(api, safeway, db):
    spots = {OLD_FIFTH: 0, SCOOTERS: 0, SEVEN_ELEVEN: 0, WIRED: 0.001, ZOUAVE: 0.002}
    for b, dlat in spots.items():
        await db.execute(
            "update establishment set geom = st_setsrid(st_makepoint(-122.3, $1), 4326) "
            "where public_id = $2",
            47.6 + dlat,
            safeway[b],
        )
    near = (await api.get(f"/v1/places/{safeway[ZOUAVE]}/nearby")).json()["data"]
    assert [x["display_name"] for x in near] == ["Safeway #900", "Safeway #458"]
    assert len(near[1]["counters"]) == 3
    near = (await api.get(f"/v1/places/{safeway[OLD_FIFTH]}/nearby")).json()["data"]
    assert [x["id"] for x in near] == [safeway[WIRED], safeway[ZOUAVE]]
    kind = (await api.get(f"/v1/places/{safeway[OLD_FIFTH]}/similar")).json()["data"]
    mine = {safeway[b] for b in (OLD_FIFTH, SCOOTERS, SEVEN_ELEVEN)}
    assert not mine & {x["id"] for part in kind.values() for x in part}


@pytest.mark.anyio
async def test_a_counter_on_the_map_speaks_for_the_store(api, safeway, db):
    """A cart has no map location. It can't take the store's address or its spot nearby."""
    mine = sorted(safeway[b] for b in (OLD_FIFTH, SCOOTERS, SEVEN_ELEVEN))
    await db.execute("update establishment set geom = null where public_id = any($1)", mine)
    for public_id, lat in ((mine[-1], 47.6), (safeway[ZOUAVE], 47.601)):
        await db.execute(
            "update establishment set geom = st_setsrid(st_makepoint(-122.3, $1), 4326) "
            "where public_id = $2",
            lat,
            public_id,
        )
    jid = await db.fetchval("select id from jurisdiction where slug = 'us-wa-king'")
    await chains.assign(db, jid)
    found = (await api.get("/v1/search", params={"q": "safeway 458"})).json()["data"]
    near = (await api.get(f"/v1/places/{safeway[ZOUAVE]}/nearby")).json()["data"]
    listed = (await api.get("/v1/chains/safeway/places")).json()["data"]
    for rows in (found, near, listed):
        [store] = [x for x in rows if x["display_name"] == "Safeway #458"]
        assert store["id"] == mine[-1] and store["location"] and len(store["counters"]) == 3


@pytest.mark.anyio
async def test_chain_locations_are_stores(api, safeway, db):
    jid = await db.fetchval("select id from jurisdiction where slug = 'us-wa-king'")
    await chains.assign(db, jid)
    d = (await api.get("/v1/chains/safeway")).json()["data"]
    assert (d["locations"], d["rated_locations"], d["permits"]) == (2, 2, 4)
    assert sum(d["tier_counts"].values()) == 4  # letters belong to permits

    body = (await api.get("/v1/chains/safeway/places")).json()
    assert body["total"] == 2
    # A store stands where its lowest counter puts it, so the D bakery makes #458 second
    assert [(x["display_name"], x["rank"]) for x in body["data"]] == [
        ("Safeway #900", 1),
        ("Safeway #458", 2),
    ]
    assert len(body["data"][1]["counters"]) == 3
    assert d["best"][0]["display_name"] == "Safeway #900"
    assert d["worst"][0]["display_name"] == "Safeway #458"

    # Every counter's page says the same thing about the store
    for b in (OLD_FIFTH, SCOOTERS, SEVEN_ELEVEN):
        brief = (await api.get(f"/v1/places/{safeway[b]}")).json()["data"]["chain"]
        assert (brief["locations"], brief["rated_locations"], brief["rank"]) == (2, 2, 2)


@pytest.mark.anyio
async def test_recently_inspected_shows_a_store_once(api, safeway, db):
    await db.execute(
        "update inspection set inspection_date = (now() at time zone 'America/Los_Angeles')::date"
        " where inspection_type = 'routine' and establishment_id in"
        " (select id from establishment where name = 'SAFEWAY #458')"
    )
    r = await api.get("/v1/feeds", params={"limit": 20})
    recent = r.json()["data"]["recently_inspected"]
    assert [x["permits"] for x in recent if x["display_name"] == "Safeway #458"] == [3]
