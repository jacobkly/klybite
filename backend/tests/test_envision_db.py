"""A Snohomish County run against the database, and what the API says about it."""

import json
from datetime import timedelta

import httpx
import pytest
from conftest import pid
from test_envision import HERFYS, QFC_FISH, SCHOOL, THAI, TODAY, FakePortal, all_places
from test_ingest_db import all_rows, fake_client, statuses

from klybite import export
from klybite.ingest.envision import SNOHOMISH
from klybite.ingest.run import paused, run_envision, run_king, set_pause

pytestmark = pytest.mark.anyio
PERMITS = 14


async def run(db, portal, root, today=TODAY, **kw):
    return await run_envision(
        db, portal=SNOHOMISH, client=portal.client, root=root, today=today, **kw
    )


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    portal = FakePortal(all_places())
    first = await run(db, portal, tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert c["facilities"] == c["facilities_fetched"] == len(portal.places)
    assert c["rows"] == c["establishments_new"] == PERMITS and c["inspections_new"] == 48
    assert c["raw_new"] == PERMITS + 48
    assert q["unknown_values"] == {} and q["listing_gaps"] == q["points_unexplained"] == 0
    assert q["violation_codes"]["violation_codes_unknown"] == {}
    stamp = await db.fetchval("select max(updated_at) from establishment")

    again = await run(db, portal, tmp_path, force=True)
    c = again["counts"]
    for k in (
        "raw_new", "facilities_fetched", "establishments_new", "establishments_updated",
        "establishments_unlisted", "inspections_new", "inspections_updated", "violations_new",
        "violations_updated", "violations_removed", "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k
    assert await db.fetchval("select max(updated_at) from establishment") == stamp


async def test_it_pulls_once_a_week_and_still_counts_as_fresh(db, tmp_path):
    portal = FakePortal(all_places())
    await run(db, portal, tmp_path)
    await db.execute("update source set last_success_at = now() - interval '3 days'")
    portal.calls.clear()

    out = await run(db, portal, tmp_path, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and portal.calls == []
    fresh = "select last_success_at > now() - interval '1 hour' from source where slug = $1"
    assert await db.fetchval(fresh, SNOHOMISH.source_slug)

    out = await run(db, portal, tmp_path, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and portal.count("searchFacilities") > 0


async def test_a_place_that_leaves_the_search_is_marked(db, tmp_path):
    portal = FakePortal(all_places())
    await run(db, portal, tmp_path)
    portal.places = [p for p in portal.places if p["facility"]["FacilityName"] != "HERFY'S BURGERS"]
    out = await run(db, portal, tmp_path, force=True)
    assert out["counts"]["establishments_unlisted"] == 1
    after = await statuses(db)
    assert after.pop(HERFYS) == "unknown" and set(after.values()) == {"active"}


async def test_violations_link_to_the_state_codes(db, tmp_path):
    await run(db, FakePortal(all_places()), tmp_path)
    rows = await db.fetch(
        """
        select distinct v.native_code, v.points, c.code, c.default_points
        from violation v left join violation_code c on c.id = v.violation_code_id
        """
    )
    assert rows and all(r["code"] and r["code"].startswith(r["native_code"]) for r in rows)
    assert all(r["points"] == r["default_points"] for r in rows)
    cold = {r["points"]: r["code"] for r in rows if r["native_code"] == "21"}
    assert cold == {10: "2110", 5: "2120"}


@pytest.fixture
async def both(api, db, tmp_path):
    """The API over King and Snohomish together."""
    await run(db, FakePortal(all_places()), tmp_path)
    return api


async def test_place_names_its_county_and_never_claims_no_closures(both, db):
    p = (await both.get(f"/v1/places/{await pid(db, THAI)}")).json()["data"]
    assert p["jurisdiction"] == {
        "slug": "us-wa-snohomish",
        "name": "Snohomish County, Washington",
        "short_name": "Snohomish County",
    }
    assert p["native_rating"] is None and p["klybite_rating"]["tier"] in "ABCD"
    assert p["counts"] == {"inspections": 11, "routine": 6, "closures": None}
    assert p["source"]["slug"] == SNOHOMISH.source_slug

    i = (await both.get(f"/v1/places/{await pid(db, THAI)}/inspections")).json()["data"][0]
    assert i["closed_business"] is None and i["score"] == 45
    assert not any(v["original_text"][0].isdigit() for v in i["violations"])


async def test_a_permit_with_no_inspections_has_no_rating_yet(both, db):
    p = (await both.get(f"/v1/places/{await pid(db, QFC_FISH)}")).json()["data"]
    assert p["counts"]["inspections"] == 0
    assert p["klybite_rating"] is None or p["klybite_rating"]["tier"] in ("NEW", "UNRATED")


async def test_counts_of_closures_are_null_where_the_county_doesnt_publish_them(both, db):
    by_slug = {j["slug"]: j for j in (await both.get("/v1/jurisdictions")).json()["data"]}
    assert by_slug["us-wa-king"]["publishes_closures"] is True
    sno = by_slug["us-wa-snohomish"]
    assert sno["publishes_closures"] is False and sno["rating_system"] is None
    assert sno["places"] == PERMITS

    q = "?jurisdiction=us-wa-snohomish"
    assert (await both.get(f"/v1/facets{q}")).json()["data"]["recent_closure"] is None
    counts = (await both.get(f"/v1/feeds{q}")).json()["data"]["counts"]
    assert counts["closures_30d"] is None and counts["closures_in"] == []
    assert (await both.get("/v1/areas/city/edmonds")).json()["data"]["closures_12m"] is None
    assert (await both.get("/v1/areas/city/seattle")).json()["data"]["closures_12m"] is not None


async def test_pins_credit_the_right_sources(both, db):
    async def credit(slug):
        return (await both.get(f"/v1/pins/{slug}")).json()["attribution"]

    king = await db.fetchval(
        "update establishment set geocode_source = 'kc_parcel' where public_id = $1 returning id",
        await pid(db, "PFE-PR-3126760"),
    )
    assert king and "King County GIS" in await credit("us-wa-king")
    sno = await credit("us-wa-snohomish")
    assert "Snohomish County Health Department" in sno and "King County" not in sno


async def test_a_county_isnt_credited_before_its_first_load(both, db):
    async def credit():
        return (await both.get("/v1/feeds")).json()["meta"]["attribution"]

    assert "Snohomish County Health Department" in await credit()
    await db.execute(
        "update source set last_success_at = null where slug = 'us-wa-snohomish-envision'"
    )
    assert "King County" in await credit() and "Snohomish" not in await credit()
    status = (await both.get("/v1/status")).json()["sources"]
    assert "us-wa-snohomish-envision" in {s["slug"] for s in status}


async def test_pins_and_feeds_cover_every_county_when_none_is_asked_for(both, db):
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint(-122.2, 47.8), 4326)::geography"
    )

    async def ids(slug=""):
        return {r[0] for r in (await both.get(f"/v1/pins{slug}")).json()["rows"]}

    king, sno = await ids("/us-wa-king"), await ids("/us-wa-snohomish")
    assert king and sno and not king & sno
    assert await ids() == king | sno

    async def feed(q=""):
        return (await both.get(f"/v1/feeds{q}")).json()["data"]

    every = {r["id"] for r in (await feed("?limit=20"))["recent_closures"]}
    assert every == {r["id"] for r in (await feed("?jurisdiction=us-wa-king"))["recent_closures"]}
    # Only King publishes closures, so the count is King's and says so
    counts, king_counts = [(await feed(q))["counts"] for q in ("", "?jurisdiction=us-wa-king")]
    assert counts["closures_30d"] == king_counts["closures_30d"] is not None
    assert [j["short_name"] for j in counts["closures_in"]] == ["King County"]
    assert (await both.get("/v1/feeds?jurisdiction=us-xx-nowhere")).status_code == 404


async def test_list_rows_and_areas_name_their_county(both, db):
    async def names(path, key=None):
        data = (await both.get(path)).json()["data"]
        return {x["jurisdiction"]["short_name"] for x in (data[key] if key else data)}

    assert await names("/v1/search?q=thai wisdom") == {"Snohomish County"}
    assert await names("/v1/areas/city/edmonds", "top_rated") == {"Snohomish County"}
    assert await names("/v1/feeds", "recently_inspected") == {"King County", "Snohomish County"}

    async def edmonds():
        area = (await both.get("/v1/areas/city/edmonds")).json()["data"]
        return [j["short_name"] for j in area["jurisdictions"]], area["jurisdiction_avg_metric"]

    counties, average = await edmonds()
    assert counties == ["Snohomish County"]
    assert average is not None

    async def move(locality, *native_ids):
        for n in native_ids:
            await db.execute(
                "update establishment set locality = $1 where public_id = $2",
                locality,
                await pid(db, n),
            )

    # A city on the county line is still compared with the county most of it is in
    await move("EDMONDS", "PFE-PR-3126760")
    assert await edmonds() == (["Snohomish County", "King County"], average)
    king = (await both.get("/v1/areas/city/seattle")).json()["data"]["jurisdiction_avg_metric"]
    assert king not in (None, average)


async def test_the_same_chain_in_two_counties(both, db):
    for slug, places in (
        ("us-wa-king", ("PFE-PR-3126760",)),
        ("us-wa-snohomish", (THAI, SCHOOL)),
    ):
        chain = await db.fetchval(
            "insert into chain (jurisdiction_id, slug, name, match) "
            "select id, 'twin', 'Twin', 'name' from jurisdiction where slug = $1 returning id",
            slug,
        )
        for p in places:
            await db.execute(
                "insert into chain_member (chain_id, establishment_id, matched_key) "
                "select $1, id, 'twin' from establishment where public_id = $2",
                chain,
                await pid(db, p),
            )

    async def counties(q=""):
        d = (await both.get(f"/v1/chains/twin{q}")).json()["data"]
        return d["jurisdiction"]["slug"], [j["short_name"] for j in d["other_jurisdictions"]]

    # The county with more locations wins when none is asked for
    assert await counties() == ("us-wa-snohomish", ["King County"])
    assert await counties("?jurisdiction=us-wa-king") == ("us-wa-king", ["Snohomish County"])


async def test_a_county_that_never_loaded_changes_nothing_for_the_others(api):
    for path in ("pins", "feeds"):
        assert "Snohomish" not in json.dumps((await api.get(f"/v1/{path}")).json())
    assert (await api.get("/v1/feeds")).json()["data"]["counts"]["closures_30d"] is not None


async def test_no_bulk_export_until_the_county_allows_reuse(db, tmp_path):
    await run(db, FakePortal(all_places()), tmp_path / "raw")
    assert await export.build_all(db, tmp_path) == []
    await run_king(db, client=fake_client(all_rows()), root=tmp_path / "raw")
    assert [x["jurisdiction"] for x in await export.build_all(db, tmp_path)] == ["us-wa-king"]


async def test_a_dead_portal_fails_the_run_and_changes_nothing(db, tmp_path):
    portal = FakePortal(all_places())
    await run(db, portal, tmp_path)
    portal.client.client = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(404))
    )
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, portal, tmp_path, force=True)
    assert set((await statuses(db)).values()) == {"active"}
    assert await db.fetchval("select count(*) from source_run where status = 'failed'") == 1
    assert (await statuses(db))[SCHOOL] == "active"
    assert await paused(db) == {}  # broken isn't the same as turned away


@pytest.mark.parametrize("status", [403, 429])
async def test_a_site_that_turns_us_away_is_paused_until_a_person_resumes_it(db, tmp_path, status):
    portal = FakePortal(all_places())
    await run(db, portal, tmp_path)
    portal.client.client = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(status))
    )
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, portal, tmp_path, force=True)
    assert str(status) in (await paused(db))[SNOHOMISH.source_slug]
    # What we already have stays up.
    assert set((await statuses(db)).values()) == {"active"}

    await set_pause(db, SNOHOMISH.source_slug, None)
    assert await paused(db) == {}


async def test_a_pull_that_failed_after_the_list_does_not_search_again(db, tmp_path):
    portal = FakePortal(all_places())
    handle = portal.handle

    def no_history(request):
        broken = request.url.path.endswith("/inspections")
        return httpx.Response(404) if broken else handle(request)

    portal.client.client = httpx.Client(transport=httpx.MockTransport(no_history))
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, portal, tmp_path)
    assert portal.count("searchFacilities") > 0

    portal.calls.clear()
    portal.client.client = httpx.Client(transport=httpx.MockTransport(handle))
    out = await run(db, portal, tmp_path, today=TODAY + timedelta(days=1))
    assert out["status"] == "success" and out["counts"]["rows"] == PERMITS
    assert portal.count("searchFacilities") == out["counts"]["searches"] == 0

    # A week later it looks for new places again.
    await run(db, portal, tmp_path, today=TODAY + timedelta(days=8))
    assert portal.count("searchFacilities") > 0
