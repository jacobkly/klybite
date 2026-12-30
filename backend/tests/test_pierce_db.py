"""A Pierce County run against the database, and what the API says about it."""

import json
from datetime import timedelta

import httpx
import pytest
from conftest import pid
from test_pierce import CAFE, DINER, TODAY, TRUCK, FakeSite, row

from klybite.ingest.accela import SOURCE_SLUG
from klybite.ingest.run import paused, run_accela

pytestmark = pytest.mark.anyio


async def run(db, site, root, today=TODAY, **kw):
    return await run_accela(db, client=site.client, root=root, today=today, **kw)


async def grades(db, permit):
    return await db.fetch(
        "select origin, value, value_rank from native_rating where establishment_id = "
        "(select id from establishment where public_id = $1) order by as_of",
        await pid(db, permit),
    )


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    first = await run(db, FakeSite(), tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert c["rows"] == c["establishments_new"] == 3 and c["inspections_new"] == 6
    assert c["pages_fetched"] == 3 and c["reports_fetched"] == 4 and c["raw_new"] == 9
    assert c["published_ratings_new"] == 2  # the truck shows none
    assert q["unknown_values"] == {} and q["violation_codes"]["violation_codes_unknown"] == {}

    c = (await run(db, FakeSite(), tmp_path, force=True))["counts"]
    for k in (
        "raw_new", "pages_fetched", "establishments_new", "establishments_updated",
        "establishments_unlisted", "inspections_new", "inspections_updated", "violations_new",
        "violations_updated", "violations_removed", "published_ratings_new",
        "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_it_pulls_once_a_week(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    site.calls.clear()
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and site.calls == []
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and "search" in site.calls


async def test_violations_link_to_the_state_codes(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    rows = await db.fetch(
        "select distinct v.native_code, v.points::int as points, c.code from violation v "
        "left join violation_code c on c.id = v.violation_code_id"
    )
    assert {tuple(r) for r in rows} == {
        ("14", 5, "1400"), ("21", 5, "2120"), ("21", 10, "2110"), ("42", 5, "4200"),
    }  # fmt: skip


async def test_the_countys_own_rating_is_shown_and_never_worked_out(api, db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    assert [tuple(r) for r in await grades(db, CAFE)] == [("published", "Great", None)]

    # As it will be once the county is on the map.
    await db.execute("update source set active = true where slug = $1", SOURCE_SLUG)

    async def shown(permit):
        return (await api.get(f"/v1/places/{await pid(db, permit)}")).json()["data"]

    cafe = await shown(CAFE)
    assert cafe["native_rating"]["value"] == "Great" and cafe["native_rating"]["rank"] is None
    assert cafe["native_rating"]["reproduced"] is None
    assert cafe["klybite_rating"]["tier"] == "A"  # 10 and 0 red
    assert (await shown(TRUCK))["native_rating"] is None
    assert (await shown(DINER))["klybite_rating"]["tier"] == "D"  # closed this month

    # The site stops showing a rating, so we do too.
    site.pages[CAFE]["grade"] = ""
    for days in (30, 37, 44):  # one of the three pages a week
        await run(db, site, tmp_path, today=TODAY + timedelta(days=days))
    assert [r["value"] for r in await grades(db, CAFE)] == ["Great", ""]
    assert (await shown(CAFE))["native_rating"] is None
    found = (await api.get("/v1/facets?jurisdiction=us-wa-pierce")).json()["data"]
    assert found["native"] == {"None": 2, "Okay": 1}


async def test_a_failed_visit_without_a_report_holds_the_letter_back(api, db, tmp_path):
    async def cafe():
        got = (await api.get(f"/v1/places/{await pid(db, CAFE)}")).json()["data"]
        k = got["klybite_rating"]
        last = got["trend"]["history"][-1]["tier"]
        return got["klybite"]["tier"], k["metric"], k["override_reason"], last

    await db.execute("update source set active = true where slug = $1", SOURCE_SLUG)
    site = FakeSite()
    rows = site.pages[CAFE]["rows"]
    rows[0] = row("13", result="A Reinspection is Required")
    report = site.reports.pop("13")
    await run(db, site, tmp_path / "without")
    assert await cafe() == ("UNRATED", None, "missing_points", "UNRATED")

    # The letter comes as soon as the points do
    site.reports["13"] = report
    await run(db, site, tmp_path / "with", force=True)
    assert await cafe() == ("A", 5.0, None, "A")


async def test_nothing_shows_the_county_until_its_source_is_active(api, db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    await db.execute(
        "update establishment set geom = st_setsrid(st_makepoint(-122.44, 47.25), 4326)::geography"
        " where jurisdiction_id = (select id from jurisdiction where slug = 'us-wa-pierce')"
    )
    cafe = await pid(db, CAFE)
    name, city = await db.fetchrow(
        "select name, locality from establishment where public_id = $1", cafe
    )

    async def get(path, **params):
        r = await api.get(f"/v1/{path}", params=params)
        return r.status_code, r.json()

    async def seen():
        found = set()
        for path, params in (
            ("search", {"q": name}),
            ("pins", {}),
        ):
            if cafe in json.dumps((await get(path, **params))[1]):
                found.add(path)
        parts = ("", "/summary", "/inspections", "/nearby", "/similar")
        for path in (*(f"places/{cafe}{x}" for x in parts), "pins/us-wa-pierce"):
            if (await get(path))[0] == 200:
                found.add(path)
        for path in ("feeds", "facets", "chains"):
            if (await get(path, jurisdiction="us-wa-pierce"))[0] == 200:
                found.add(path)
        if (await get(f"areas/city/{city.lower().replace(' ', '-')}"))[0] == 200:
            found.add("area")
        if "us-wa-pierce" in json.dumps((await get("jurisdictions"))[1]):
            found.add("jurisdictions")
        return found

    assert await seen() == set()
    await db.execute("update source set active = true where slug = $1", SOURCE_SLUG)
    assert len(await seen()) == 13


async def test_a_refusal_pauses_the_source(db, tmp_path):
    site = FakeSite()
    site.fail = {CAFE: 403}
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, site, tmp_path)
    assert "turned us away" in (await paused(db))[SOURCE_SLUG]
    assert await db.fetchval("select count(*) from inspection") == 0
