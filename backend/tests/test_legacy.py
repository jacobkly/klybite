"""King County legacy history (vbyt-shxd): linking, cutover and idempotence."""

import copy
import json
from datetime import date

import pytest
from test_ingest_db import FIXTURES, TODAY, all_rows, fake_client

from klybite.ingest.king import legacy
from klybite.ingest.run import RunFailed, run_king, run_king_legacy

pytestmark = pytest.mark.anyio

LEGACY_COLUMNS = json.loads((FIXTURES / "legacy_columns.json").read_text("utf-8"))


def legacy_rows() -> list[dict]:
    return json.loads((FIXTURES / "legacy.json").read_text("utf-8"))


def legacy_client(rows, updated: int = 1764201600):
    return fake_client(rows, columns=LEGACY_COLUMNS, updated=updated)


def pre_cutover_serials(rows) -> set[str]:
    return {r["inspection_serial_num"] for r in rows if r["inspection_date"] < "2021"}


async def legacy_inspections(db, business_id: str) -> list:
    return await db.fetch(
        """
        select i.* from inspection i
        join source s on s.id = i.source_id and s.slug = $2
        join establishment_source_link l on l.establishment_id = i.establishment_id
        where l.source_business_id = $1
        """,
        business_id,
        legacy.SOURCE_SLUG,
    )


def test_expected_columns_match_the_recorded_dataset():
    from klybite.ingest.socrata import diff_columns

    drift = diff_columns(legacy.EXPECTED_COLUMNS, LEGACY_COLUMNS)
    assert not drift.breaking and not drift.missing and not drift.changed


def test_record_ids_use_the_source_violation_id():
    rows = [
        {"inspection_serial_num": "DA1", "violation_record_id": "IV1"},
        {"inspection_serial_num": "DA1", "violation_record_id": None},
        {"inspection_serial_num": "DA1", "violation_record_id": None},
    ]
    assert legacy.record_ids(rows) == ["DA1:IV1", "DA1:none", "DA1:none:1"]
    ids = legacy.record_ids(legacy_rows())
    assert len(ids) == len(set(ids))


def test_adapt_matches_the_current_shape():
    row = {"inspection_closed_business": True, "grade": "2", "name": "X"}
    assert legacy.adapt(row) == {"inspection_closed_business": "Yes", "name": "X"}
    assert legacy.adapt({"inspection_closed_business": False})["inspection_closed_business"] == "No"


def test_junk_rows_are_unusable():
    assert not legacy.usable({"inspection_date": None, "inspection_serial_num": None})
    assert legacy.usable(
        {"inspection_date": "2010-01-01T00:00:00.000", "inspection_serial_num": "D"}
    )


async def test_history_attaches_to_current_places(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    n_est = await db.fetchval("select count(*) from establishment")
    before = await db.fetchval(
        "select min(first_seen_at) from establishment e join establishment_source_link l "
        "on l.establishment_id = e.id where l.source_business_id = 'PFE-PR-3126716'"
    )
    rows = legacy_rows()
    out = await run_king_legacy(db, client=legacy_client(rows), root=tmp_path, today=TODAY)
    c = out["counts"]
    assert out["status"] == "success"
    assert c["rows"] == len(rows) and c["raw_new"] == len(rows)
    assert c["legacy_businesses"] == 6 and c["legacy_linked_by_serial"] == 6
    assert c["legacy_unlinked"] == 0
    assert c["establishments_new"] == 0 and c["establishments_skipped"] == 0
    assert c["inspections_new"] == len(pre_cutover_serials(rows))
    assert c["published_ratings_new"] == 0
    assert out["quality"]["unknown_values"] == {}
    assert await db.fetchval("select count(*) from establishment") == n_est

    # Only visits before the cutover, linked to the right place
    insp = await legacy_inspections(db, "PFE-PR-3126716")
    assert insp and all(i["inspection_date"] < legacy.CUTOVER for i in insp)
    assert {i["source_inspection_id"] for i in insp} == pre_cutover_serials(
        [r for r in rows if r["business_id"] == "PR0001013"]
    )
    after = await db.fetchval(
        "select first_seen_at from establishment e join establishment_source_link l "
        "on l.establishment_id = e.id where l.source_business_id = 'PFE-PR-3126716'"
    )
    assert after.date() == date(2006, 2, 2) < before.date()

    # Violations come along, with their codes where the source had one
    v = await db.fetch(
        "select v.native_code, v.violation_code_id as code_id from violation v join inspection i "
        "on i.id = v.inspection_id where i.id = any($1::uuid[])",
        [i["id"] for i in insp],
    )
    assert v and any(x["native_code"] and x["code_id"] for x in v)
    assert any(x["native_code"] is None for x in v)  # 2006 to 2008 text has no code

    # Place details still come from the current dataset
    name = await db.fetchval(
        "select e.name from establishment e join establishment_source_link l "
        "on l.establishment_id = e.id where l.source_business_id = 'PFE-PR-3126716'"
    )
    current = [r for r in all_rows() if r["business_id"] == "PFE-PR-3126716"]
    assert name == max(current, key=lambda r: r["inspection_date"])["name"]


async def test_rerun_and_forced_rerun_change_nothing(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    rows = legacy_rows()
    await run_king_legacy(db, client=legacy_client(rows), root=tmp_path, today=TODAY)
    stamp = await db.fetchval("select max(updated_at) from establishment")

    second = await run_king_legacy(db, client=legacy_client(rows), root=tmp_path, today=TODAY)
    assert second["counts"]["skipped"]

    third = await run_king_legacy(
        db, client=legacy_client(rows), root=tmp_path, today=TODAY, force=True
    )
    c = third["counts"]
    for k in (
        "raw_new", "legacy_links_new", "establishments_updated", "inspections_new",
        "inspections_updated", "violations_new", "violations_updated", "violations_removed",
        "klybite_ratings_written", "reproduced_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k
    assert await db.fetchval("select max(updated_at) from establishment") == stamp

    # The current source's daily run leaves the history alone
    again = await run_king(
        db, client=fake_client(all_rows()), root=tmp_path, today=TODAY, force=True
    )
    assert again["counts"]["violations_removed"] == 0
    assert len(await legacy_inspections(db, "PFE-PR-3126716")) == len(
        pre_cutover_serials([r for r in rows if r["business_id"] == "PR0001013"])
    )


async def test_falls_back_to_name_and_address(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    rows = copy.deepcopy(legacy_rows())
    for r in rows:  # no shared serials, so only the name and address can link it
        if r["business_id"] == "PR0031730":
            r["inspection_serial_num"] = "ZZ" + r["inspection_serial_num"]
    out = await run_king_legacy(db, client=legacy_client(rows), root=tmp_path, today=TODAY)
    c = out["counts"]
    assert c["legacy_linked_by_serial"] == 5 and c["legacy_linked_by_name_address"] == 1
    link = await db.fetchrow(
        "select l.match_method, l.match_confidence, c.source_business_id as current_id "
        "from establishment_source_link l join establishment_source_link c "
        "on c.establishment_id = l.establishment_id and c.source_business_id like 'PFE-%' "
        "where l.source_business_id = 'PR0031730'"
    )
    assert link["match_method"] == "name_address" and float(link["match_confidence"]) == 0.8
    assert link["current_id"] == "PFE-PR-3131885"


async def test_unlinked_business_is_skipped(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)
    n_est = await db.fetchval("select count(*) from establishment")
    rows = legacy_rows()
    stray = copy.deepcopy([r for r in rows if r["business_id"] == "PR0021590"])
    for r in stray:
        r |= {
            "business_id": "PR9999999",
            "name": "NOWHERE CAFE",
            "address": "1 NOWHERE WAY",
            "inspection_serial_num": "ZZ" + r["inspection_serial_num"],
        }
    rows += stray
    out = await run_king_legacy(db, client=legacy_client(rows), root=tmp_path, today=TODAY)
    c = out["counts"]
    assert c["legacy_unlinked"] == 1 and c["establishments_skipped"] == 1
    assert c["establishments_new"] == 0
    assert c["raw_new"] == len(rows)  # still kept as published
    assert await db.fetchval("select count(*) from establishment") == n_est
    assert not await db.fetchval(
        "select count(*) from inspection where source_inspection_id like 'ZZ%'"
    )


async def test_needs_the_current_source_first(db, tmp_path):
    with pytest.raises(RunFailed, match="first"):
        await run_king_legacy(db, client=legacy_client(legacy_rows()), root=tmp_path, today=TODAY)
    status = await db.fetchval(
        "select r.status from source_run r join source s on s.id = r.source_id "
        "where s.slug = $1 order by r.started_at desc limit 1",
        legacy.SOURCE_SLUG,
    )
    assert status == "failed"
