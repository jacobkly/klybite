"""Chains: brand keys from names, grouping rules, and the chain endpoints."""

from uuid import uuid4

import pytest
from conftest import pid

from klybite import chains
from klybite.chains import CURATED, Place, brand_key, curated, group
from klybite.ingest.text import display_name, normalize_name

OLD_FIFTH = "PFE-PR-3126712"  # A, 0 red points
ZOUAVE = "PFE-PR-3126713"  # NEW
SEVEN_ELEVEN = "PFE-PR-3126716"  # A, 3.33
SCOOTERS = "PFE-PR-3126760"  # D
WIRED = "PFE-PR-3131885"  # A, 0


@pytest.mark.parametrize(
    "name,key",
    [
        ("safeway inc 494", "safeway"),
        ("safeway store 1966", "safeway"),
        ("7 eleven store 2360 14360a", "7 eleven"),
        ("7 eleven inc mkt 2361 27284b", "7 eleven"),
        ("qfc 807 university village", "qfc"),
        ("mercurys coffee co", "mercurys coffee"),
        ("the habit burger grill", "habit burger grill"),
        ("starbucks coffee company 66834", "starbucks coffee"),
        ("24 hour fitness", "24 hour fitness"),  # a leading number is part of the name
        ("taco time", "taco time"),
    ],
)
def test_brand_key(name, key):
    assert brand_key(name) == key


def test_curated_matches_whole_words_longest_first():
    assert curated("starbucks coffee") == curated("starbucks") == "starbucks"
    assert curated("whole foods market totem lake") == "whole-foods-market"
    assert curated("afc zenshi safeway") == "afc-sushi"
    assert curated("safewayish") is None
    assert curated("qfcx") is None


def test_every_curated_slug_matches_itself():
    # Otherwise a name-only chain could take a curated slug.
    for slug in CURATED:
        assert curated(slug.replace("-", " ")) == slug, slug


def place(name, address):
    return Place(uuid4(), name, name.title(), address)


def test_group_rules():
    places = [
        # Curated: two addresses are enough, store numbers don't matter
        place("starbucks coffee 1", "1 A ST"),
        place("starbucks 2", "2 B ST"),
        # Name only: needs three addresses
        place("taco time", "1 A ST"),
        place("taco time", "2 B ST"),
        place("taco time", "3 C ST"),
        place("just poke", "1 A ST"),
        place("just poke", "2 B ST"),
        # Many stands at one address aren't a chain
        *[place("levy restaurants lumen field", "800 OCCIDENTAL AVE S") for _ in range(9)],
        # Too generic
        place("pho 99", "1 A ST"),
        place("pho 175", "2 B ST"),
        place("pho 88", "3 C ST"),
    ]
    found, members = group(places)
    assert found == {
        "starbucks": ("Starbucks", "curated"),
        "taco-time": ("Taco Time", "name"),
    }
    assert (
        sorted(k for _, k in members.values())
        == ["starbucks", "starbucks coffee"] + ["taco time"] * 3
    )


def test_name_only_chain_picks_a_clean_name():
    found, _ = group(
        [
            place("zeeks pizza 1", "1 A ST"),
            Place(uuid4(), "zeeks pizza", "Zeek's Pizza", "2 B ST"),
            Place(uuid4(), "zeeks pizza", "Zeek's Pizza", "3 C ST"),
        ]
    )
    assert found["zeeks-pizza"] == ("Zeek's Pizza", "name")


# --- database and API ------------------------------------------------------------------


async def rename(db, business_id, name, address):
    await db.execute(
        "update establishment set name = $2, name_normalized = $3, display_name = $4, "
        "address_line1 = $5 where id = (select establishment_id from "
        "establishment_source_link where source_business_id = $1)",
        business_id,
        name,
        normalize_name(name),
        display_name(name),
        address,
    )


@pytest.fixture
async def starbucks(api, db):
    """Four fixture places renamed into one chain: A 0, A 3.33, D and NEW."""
    await rename(db, OLD_FIFTH, "STARBUCKS COFFEE #101", "1 FIRST AVE")
    await rename(db, SEVEN_ELEVEN, "STARBUCKS #202", "2 SECOND AVE")
    await rename(db, SCOOTERS, "STARBUCKS COFFEE COMPANY #303", "3 THIRD AVE")
    await rename(db, ZOUAVE, "STARBUCKS", "4 FOURTH AVE")
    jid = await db.fetchval("select id from jurisdiction where slug = 'us-wa-king'")
    first = await chains.assign(db, jid)
    assert first["chains"] == 1 and first["chain_rows_written"] == 5
    return {b: await pid(db, b) for b in (OLD_FIFTH, SEVEN_ELEVEN, SCOOTERS, ZOUAVE, WIRED)}


@pytest.mark.anyio
async def test_assign_is_idempotent_and_drops_stale(starbucks, db):
    jid = await db.fetchval("select id from jurisdiction where slug = 'us-wa-king'")
    again = await chains.assign(db, jid)
    assert again == {"chains": 1, "chain_rows_written": 0, "chain_rows_removed": 0}
    keys = await db.fetch("select matched_key from chain_member order by matched_key")
    assert [r["matched_key"] for r in keys] == [
        "starbucks",
        "starbucks",
        "starbucks coffee",
        "starbucks coffee",
    ]

    # Rename three of them away and the chain goes, along with its members
    for b, name in ((OLD_FIFTH, "RED CAFE"), (SEVEN_ELEVEN, "BLUE CAFE"), (SCOOTERS, "TACO SPOT")):
        await rename(db, b, name, f"{name} ST")
    gone = await chains.assign(db, jid)
    assert gone["chains"] == 0 and gone["chain_rows_removed"] == 5
    assert await db.fetchval("select count(*) from chain_member") == 0


@pytest.mark.anyio
async def test_chain_endpoint(api, starbucks):
    r = await api.get("/v1/chains/starbucks")
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["name"] == "Starbucks" and d["match"] == "curated"
    assert d["jurisdiction"]["slug"] == "us-wa-king" and d["other_jurisdictions"] == []
    assert d["locations"] == 4 and d["rated_locations"] == 3
    assert d["tier_counts"] == {"A": 2, "B": 0, "C": 0, "D": 1, "NEW": 1, "UNRATED": 0}
    assert d["best"][0]["id"] == starbucks[OLD_FIFTH]
    assert d["worst"][0]["id"] == starbucks[SCOOTERS]
    assert starbucks[ZOUAVE] not in {x["id"] for x in d["best"] + d["worst"]}
    assert d["chain_percentile"] == 100  # the only chain
    assert r.headers["cache-control"].startswith("public")

    assert (await api.get("/v1/chains/starbucks?jurisdiction=us-wa-king")).status_code == 200
    missing = await api.get("/v1/chains/starbucks?jurisdiction=us-or-nowhere")
    assert missing.status_code == 404
    assert (await api.get("/v1/chains/nope")).status_code == 404
    assert (await api.get("/v1/chains/Bad_Slug")).status_code == 422


@pytest.mark.anyio
async def test_chain_places_ranked(api, starbucks):
    r = await api.get("/v1/chains/starbucks/places")
    body = r.json()
    assert body["total"] == 4
    assert [x["id"] for x in body["data"]] == [
        starbucks[b] for b in (OLD_FIFTH, SEVEN_ELEVEN, SCOOTERS, ZOUAVE)
    ]
    assert [x["rank"] for x in body["data"]] == [1, 2, 3, None]
    assert body["data"][1]["metric"] == pytest.approx(3.33, abs=0.01)

    worst = (await api.get("/v1/chains/starbucks/places?sort=worst&limit=1")).json()["data"]
    assert [x["id"] for x in worst] == [starbucks[SCOOTERS]]
    page2 = (await api.get("/v1/chains/starbucks/places?limit=2&offset=2")).json()["data"]
    assert [x["id"] for x in page2] == [starbucks[SCOOTERS], starbucks[ZOUAVE]]


@pytest.mark.anyio
async def test_chain_list_and_place_brief(api, starbucks, db):
    r = await api.get("/v1/chains", params={"jurisdiction": "us-wa-king", "q": "star"})
    assert [c["id"] for c in r.json()["data"]] == ["starbucks"]
    none = await api.get("/v1/chains", params={"jurisdiction": "us-wa-king", "q": "zzz"})
    assert none.json()["data"] == []
    assert (await api.get("/v1/chains", params={"jurisdiction": "us-xx"})).status_code == 404

    brief = (await api.get(f"/v1/places/{starbucks[SEVEN_ELEVEN]}")).json()["data"]["chain"]
    assert brief == {
        "id": "starbucks",
        "name": "Starbucks",
        "locations": 4,
        "rated_locations": 3,
        "rank": 2,
        "avg_metric": brief["avg_metric"],
    }
    assert brief["avg_metric"] is not None
    new = (await api.get(f"/v1/places/{starbucks[ZOUAVE]}")).json()["data"]["chain"]
    assert new["rank"] is None
    alone = (await api.get(f"/v1/places/{starbucks[WIRED]}")).json()["data"]["chain"]
    assert alone is None

    # Closed locations drop out of the counts
    await db.execute(
        "update establishment set status = 'closed_permanently' where public_id = $1",
        starbucks[SCOOTERS],
    )
    d = (await api.get("/v1/chains/starbucks")).json()["data"]
    assert d["locations"] == 3 and d["tier_counts"]["D"] == 0


@pytest.mark.anyio
async def test_chain_average_needs_three_rated(api, starbucks, db):
    assert (await api.get("/v1/chains/starbucks")).json()["data"]["avg_metric"] is not None
    await db.execute(
        "update establishment set status = 'closed_permanently' where public_id = $1",
        starbucks[OLD_FIFTH],
    )
    d = (await api.get("/v1/chains/starbucks")).json()["data"]
    assert d["rated_locations"] == 2
    assert d["avg_metric"] is None and d["chain_percentile"] is None
    brief = (await api.get(f"/v1/places/{starbucks[SEVEN_ELEVEN]}")).json()["data"]["chain"]
    assert (brief["rated_locations"], brief["rank"], brief["avg_metric"]) == (2, 1, None)


def test_name_only_chain_drops_legal_suffix_and_skips_schools():
    found, _ = group(
        [Place(uuid4(), "pagliacci pizza inc", "Pagliacci Pizza INC", f"{i} A ST") for i in "123"]
        + [Place(uuid4(), "sunrise elementary school", "Sunrise", f"{i} B ST") for i in "123"]
    )
    assert found == {"pagliacci-pizza": ("Pagliacci Pizza", "name")}
