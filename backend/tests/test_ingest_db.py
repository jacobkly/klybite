"""Raw store, normalizer, ratings and a full King run against the database.

Uses a fake Socrata portal built from the recorded fixtures, so it runs offline.
"""

import json
from datetime import date, timedelta
from pathlib import Path

import httpx
import pytest
from conftest import become

from klybite.ingest import king, raw
from klybite.ingest.run import RunFailed, run_king
from klybite.ingest.socrata import SocrataClient

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).parent / "fixtures" / "king"
MIGRATIONS = Path(__file__).parents[2] / "supabase" / "migrations"
CASES = [
    "normal",
    "zero_violation",
    "closure",
    "return_inspection",
    "mobile_food_unit",
    "null_risk",
]
TODAY = date(2026, 11, 19)


def all_rows() -> list[dict]:
    return [r for c in CASES for r in json.loads((FIXTURES / f"{c}.json").read_text("utf-8"))]


def fake_client(rows: list[dict], columns=None, updated: int = 1795101321) -> SocrataClient:
    columns = columns or json.loads((FIXTURES / "columns.json").read_text("utf-8"))

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/columns.json"):
            return httpx.Response(200, json=columns)
        if path.startswith("/api/views/"):
            return httpx.Response(200, json={"rowsUpdatedAt": updated})
        q = request.url.params
        if q.get("$select") == "count(*)":
            return httpx.Response(200, json=[{"count": str(len(rows))}])
        off, lim = int(q["$offset"]), int(q["$limit"])
        return httpx.Response(200, json=rows[off : off + lim])

    http = httpx.Client(transport=httpx.MockTransport(handler))
    return SocrataClient(king.DOMAIN, client=http, delay=0, sleep=lambda s: None)


def test_blob_round_trip(tmp_path):
    recs = [{"b": 1, "a": "é"}, {"x": None}]
    raw.write_blob(tmp_path, "s/2026-11-19/r.ndjson.gz", recs)
    assert raw.read_blob_line(tmp_path, "s/2026-11-19/r.ndjson.gz", 1) == {"x": None}
    assert raw.read_blob_line(tmp_path, "s/2026-11-19/r.ndjson.gz", 0) == recs[0]


def test_content_hash_ignores_key_order():
    assert raw.content_hash({"a": 1, "b": 2}) == raw.content_hash({"b": 2, "a": 1})
    assert raw.content_hash({"a": 1}) != raw.content_hash({"a": 2})


async def test_raw_store_only_writes_new_versions(db, tmp_path):
    source_id = await db.fetchval("select id from source where slug = $1", king.SOURCE_SLUG)

    async def run(records):
        run_id = await db.fetchval(
            "insert into source_run (source_id, status, code_version) "
            "values ($1, 'running', 'test') returning id",
            source_id,
        )
        ids, n = await raw.store(
            db, root=tmp_path, source_id=source_id, source_slug="s", run_id=run_id,
            run_date="2026-11-19", records=records,
        )  # fmt: skip
        return run_id, ids, n

    _, ids1, n1 = await run([("a", {"v": 1}), ("b", {"v": 2})])
    run2, ids2, n2 = await run([("a", {"v": 1}), ("b", {"v": 3})])
    assert (n1, n2) == (2, 1)
    assert ids2["a"] == ids1["a"] and ids2["b"] != ids1["b"]
    row = await db.fetchrow("select * from raw_record where id = $1", ids2["b"])
    assert row["first_seen_run"] == run2
    assert raw.read_blob_line(tmp_path, row["blob_uri"], row["blob_line"]) == {"v": 3}
    assert (
        await db.fetchval("select last_seen_run from raw_record where id = $1", ids1["a"]) == run2
    )


async def test_full_run_then_rerun_changes_nothing(db, tmp_path):
    rows = all_rows()
    first = await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    c = first["counts"]
    assert first["status"] == "success"
    assert c["rows"] == len(rows) and c["raw_new"] == len(rows)
    assert c["establishments_new"] == 6 and c["establishments"] == 6
    assert c["inspections_new"] == 38
    assert c["published_ratings_new"] == 6
    assert c["klybite_ratings_written"] == 6
    assert c["reproduced_ratings_written"] == 5
    assert c["trends_written"] == 6

    q = first["quality"]["ratings"]
    assert q["published_agreement"] == 1.0
    assert q["published_compared"] == 5 and q["published_not_reproducible"] == 1
    assert q["tiers"] == {"A": 3, "B": 1, "D": 1, "NEW": 1}
    assert first["quality"]["unknown_values"] == {}

    stamp = await db.fetchval("select max(updated_at) from establishment")

    # Same watermark: skips the pull but still rates, and nothing changes
    second = await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    assert second["counts"]["skipped"]
    assert second["counts"]["klybite_ratings_written"] == 0
    assert second["counts"]["reproduced_ratings_written"] == 0
    assert second["counts"]["trends_written"] == 0

    # Forced full pull of the same data: still no changes anywhere
    third = await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY, force=True)
    c3 = third["counts"]
    assert c3["raw_new"] == 0
    for k in (
        "establishments_new", "establishments_updated", "inspections_new",
        "inspections_updated", "violations_new", "violations_updated", "violations_removed",
        "published_ratings_new", "klybite_ratings_written", "reproduced_ratings_written",
        "trends_written",
    ):  # fmt: skip
        assert c3[k] == 0, k
    assert await db.fetchval("select max(updated_at) from establishment") == stamp


async def test_ratings_carry_over_to_v3(db, tmp_path):
    """The API reads only the newest method, so the migration can't leave the site empty."""
    ratings = (
        "select establishment_id, as_of, tier, metric, percentile, inspections_used, "
        "confidence, override_reason from klybite_rating where method_version = 'kly-wa-v3' "
        "order by establishment_id"
    )
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    await become(db, None)
    worked_out = await db.fetch(ratings)

    # As a server has it before the update
    for table in ("klybite_rating", "klybite_trend"):
        await db.execute(f"update {table} set method_version = 'kly-wa-v2'")
    # Two failed inspections without points: a recent one, and one too old to matter
    failed = (
        "update inspection set result_normalized = 'fail', red_points = null, "
        "inspection_date = $2 where id = (select id from inspection "
        "where establishment_id = $1 and inspection_type = 'routine' limit 1)"
    )
    held, old = worked_out[0]["establishment_id"], worked_out[1]["establishment_id"]
    assert await db.execute(failed, held, TODAY - timedelta(days=30)) == "UPDATE 1"
    assert await db.execute(failed, old, date(2007, 1, 23)) == "UPDATE 1"
    for _ in range(2):  # safe to run more than once
        await db.execute((MIGRATIONS / "20261230010000_kly_wa_v3.sql").read_text("utf-8"))
    assert await db.fetch(ratings) == worked_out[1:]
    trends = await db.fetch("select method_version, count(*) from klybite_trend group by 1")
    assert dict(trends) == {"kly-wa-v2": 6, "kly-wa-v3": 5}


async def test_derived_values_after_a_run(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    e = await db.fetchrow(
        """
        select e.*, k.tier, k.metric, k.percentile, k.confidence, k.override_reason
        from establishment e
        join establishment_source_link l on l.establishment_id = e.id
        join klybite_rating k on k.establishment_id = e.id and k.is_current
        where l.source_business_id = 'PFE-PR-3126760'
        """
    )
    assert e["display_name"] == "Scooter's Burgers"
    assert e["public_id"].startswith("k") and len(e["public_id"]) == 8
    assert (e["tier"], e["override_reason"]) == ("D", "recent_closure")
    assert e["metric"] == 16.25 and e["percentile"] == 20

    native = await db.fetch(
        "select origin, value, value_rank from native_rating where establishment_id = $1 "
        "order by origin",
        e["id"],
    )
    assert [tuple(r) for r in native] == [
        ("published", "Needs To Improve", 4),
        ("reproduced", "Needs To Improve", 4),
    ]
    # Official text is stored exactly as published
    texts = await db.fetch(
        "select v.original_text from violation v join inspection i on i.id = v.inspection_id "
        "where i.source_inspection_id = 'PFE-DARL1OPPK' order by v.original_text"
    )
    assert texts[0]["original_text"].startswith("1400 - Raw meats")
    run = await db.fetchrow(
        "select status, watermark_to, finished_at from source_run order by started_at desc"
    )
    assert run["status"] == "success" and run["watermark_to"] == "1795101321"


async def test_grade_change_adds_a_new_published_rating(db, tmp_path):
    rows = all_rows()
    await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    regraded = [
        {**r, "grade": "Excellent"} if r["business_id"] == "PFE-PR-3126716" else r for r in rows
    ]
    later = date(2026, 11, 20)
    out = await run_king(
        db, client=fake_client(regraded, updated=1795200000), root=tmp_path, today=later
    )
    c = out["counts"]
    assert c["published_ratings_new"] == 1
    assert c["raw_new"] == 10  # every row of that business has a new hash
    assert c["inspections_updated"] == 8  # raw pointers moved, nothing else
    assert c["inspections_new"] == 0 and c["violations_removed"] == 0
    history = await db.fetch(
        """
        select n.value from native_rating n
        join establishment_source_link l on l.establishment_id = n.establishment_id
        where l.source_business_id = 'PFE-PR-3126716' and n.origin = 'published'
        order by n.as_of
        """
    )
    assert [r["value"] for r in history] == ["Good", "Excellent"]


async def test_breaking_drift_fails_and_is_logged(db, tmp_path):
    cols = json.loads((FIXTURES / "columns.json").read_text("utf-8"))
    cols = [c for c in cols if c["fieldName"] != "grade"]
    with pytest.raises(RunFailed):
        await run_king(db, client=fake_client(all_rows(), columns=cols), root=tmp_path)
    run = await db.fetchrow("select status, error from source_run order by started_at desc")
    assert run["status"] == "failed" and "grade" in run["error"]
    assert await db.fetchval("select count(*) from establishment") == 0


async def test_big_row_drop_fails(db, tmp_path):
    rows = all_rows()
    await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    with pytest.raises(RunFailed, match="row count fell"):
        await run_king(db, client=fake_client(rows[:10], updated=1), root=tmp_path, today=TODAY)


async def statuses(db) -> dict[str, str]:
    return {
        r["source_business_id"]: r["status"]
        for r in await db.fetch(
            "select l.source_business_id, e.status from establishment e "
            "join establishment_source_link l on l.establishment_id = e.id"
        )
    }


async def test_a_place_the_source_drops_is_marked_and_comes_back(db, tmp_path):
    rows = all_rows()
    gone = "PFE-PR-3126716"
    rest = [r for r in rows if r["business_id"] != gone]
    first = await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    assert first["counts"]["establishments_unlisted"] == 0

    out = await run_king(db, client=fake_client(rest, updated=1), root=tmp_path, today=TODAY)
    assert out["counts"]["establishments_unlisted"] == 1
    after = await statuses(db)
    assert after.pop(gone) == "unknown" and set(after.values()) == {"active"}
    # Its record stays, but it's out of the comparison with other places
    k = await db.fetchrow(
        """
        select k.tier, k.percentile,
          (select count(*) from inspection i where i.establishment_id = l.establishment_id) as n
        from establishment_source_link l
        join klybite_rating k on k.establishment_id = l.establishment_id and k.is_current
        where l.source_business_id = $1
        """,
        gone,
    )
    assert (k["tier"], k["percentile"]) == ("A", None) and k["n"] > 0
    assert out["quality"]["ratings"]["published_compared"] == 4

    again = await run_king(
        db, client=fake_client(rest, updated=1), root=tmp_path, today=TODAY, force=True
    )
    assert again["counts"]["establishments_unlisted"] == 0

    back = await run_king(db, client=fake_client(rows, updated=2), root=tmp_path, today=TODAY)
    assert back["counts"]["establishments_relisted"] == 1
    assert set((await statuses(db)).values()) == {"active"}


async def test_a_mass_disappearance_fails_the_run(db, tmp_path, monkeypatch):
    monkeypatch.setattr("klybite.ingest.run.MIN_UNLISTED_ALARM", 0)
    rows = all_rows()
    rest = [r for r in rows if r["business_id"] != "PFE-PR-3126716"]
    await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    with pytest.raises(RunFailed, match="1 of 6 places"):
        await run_king(db, client=fake_client(rest, updated=1), root=tmp_path, today=TODAY)
    assert set((await statuses(db)).values()) == {"active"}

    # Once someone has checked that it's real
    out = await run_king(
        db, client=fake_client(rest, updated=1), root=tmp_path, today=TODAY, force=True
    )
    assert out["counts"]["establishments_unlisted"] == 1


async def test_unknown_values_are_reported(db, tmp_path):
    rows = all_rows()
    rows[0] = {**rows[0], "inspection_type": "Brand New Type"}
    out = await run_king(db, client=fake_client(rows), root=tmp_path, today=TODAY)
    assert out["quality"]["unknown_values"] == {"inspection_type": {"Brand New Type": 1}}
