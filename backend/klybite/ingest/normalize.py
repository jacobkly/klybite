"""Normalizer: staged records -> establishment, inspection, violation, published rating.

Set-based upserts through temp tables. Rows are only written when something
actually changed (`is distinct from`), so a second run on the same input touches
nothing. Establishments and inspections are never deleted. Violations of an
inspection that's in this pull are replaced to match the source exactly, since a
corrected violation shows up under a new key.

Unless `source.full_list` is false, every pull is the source's full list, so a place that's
missing from it isn't listed any more. Its status turns to `unknown`, since the source
doesn't say if it closed, moved or changed its permit. It turns back to `active` if the
source lists it again.

With `link_only`, the source can only add inspections to places that are already
linked to it. Unlinked businesses are skipped and place details are left alone,
apart from widening the first and last seen dates. The legacy King County history
uses this.

Runs inside the caller's transaction.
"""

from __future__ import annotations

import base64
import hashlib
import json
import uuid
from datetime import UTC, date, datetime, time
from uuid import UUID

import asyncpg

from klybite.ingest.staged import StagedEstablishment
from klybite.ingest.text import display_name, normalize_name


def public_id(jurisdiction_slug: str, business_id: str, taken: set[str]) -> str:
    """Short, stable public id. Derived from the source id, so a fresh rebuild gives
    the same ids. Lengthened in the rare case of a collision."""
    h = base64.b32encode(hashlib.sha1(f"{jurisdiction_slug}:{business_id}".encode()).digest())
    h = h.decode().lower()
    for n in (7, 9, 11, 13, 15):
        pid = "k" + h[:n]
        if pid not in taken:
            return pid
    raise RuntimeError(f"public id collision for {business_id}")


_EST_COLS = """
  business_id text, establishment_id uuid, public_id text, name text, name_normalized text,
  display_name text, address_line1 text, locality text, region text, postal_code text,
  country_code text, establishment_type text, native_type text, risk_level text,
  native_risk_category text, native_attributes jsonb, first_seen timestamptz,
  last_seen timestamptz, published_rating text
"""
_INSP_COLS = """
  business_id text, source_inspection_id text, inspection_date date, inspection_type text,
  native_inspection_type text, score numeric, score_direction text, red_points numeric,
  blue_points numeric, native_result text, result_normalized text, closed_business boolean,
  raw_record_ids bigint[], red_points_low numeric, red_points_high numeric,
  blue_points_worked_out numeric
"""
_VIOL_COLS = """
  source_inspection_id text, source_violation_id text, native_code text, severity text,
  points numeric, original_text text, raw_record_id bigint
"""


_UPDATE_EST = """
    update establishment e set
      name = s.name, name_normalized = s.name_normalized, display_name = s.display_name,
      address_line1 = s.address_line1, locality = s.locality, region = s.region,
      postal_code = s.postal_code, country_code = s.country_code,
      establishment_type = s.establishment_type, native_type = s.native_type,
      risk_level = s.risk_level, native_risk_category = s.native_risk_category,
      native_attributes = s.native_attributes,
      first_seen_at = least(e.first_seen_at, s.first_seen),
      last_seen_at = greatest(e.last_seen_at, s.last_seen)
    from stg_est s
    where e.id = s.establishment_id and s.public_id is null
      and (e.name, e.name_normalized, e.display_name, e.address_line1, e.locality,
           e.region, e.postal_code, e.country_code, e.establishment_type, e.native_type,
           e.risk_level, e.native_risk_category, e.native_attributes,
           least(e.first_seen_at, s.first_seen), greatest(e.last_seen_at, s.last_seen))
      is distinct from
          (s.name, s.name_normalized, s.display_name, s.address_line1, s.locality,
           s.region, s.postal_code, s.country_code, s.establishment_type, s.native_type,
           s.risk_level, s.native_risk_category, s.native_attributes,
           e.first_seen_at, e.last_seen_at)
"""
# Only the seen dates, for a source that adds history but doesn't own the details.
_SEEN_ONLY = """
update establishment e set
  first_seen_at = least(e.first_seen_at, s.first_seen),
  last_seen_at = greatest(e.last_seen_at, s.last_seen)
from stg_est s
where e.id = s.establishment_id
  and (least(e.first_seen_at, s.first_seen), greatest(e.last_seen_at, s.last_seen))
  is distinct from (e.first_seen_at, e.last_seen_at)
"""


async def _temp(conn: asyncpg.Connection, name: str, cols: str, records: list[tuple]) -> None:
    await conn.execute(f"drop table if exists {name}")
    await conn.execute(f"create temp table {name} ({cols}) on commit drop")
    if records:
        await conn.copy_records_to_table(name, records=records)


async def normalize(
    conn: asyncpg.Connection,
    *,
    source_id: UUID,
    jurisdiction_id: UUID,
    jurisdiction_slug: str,
    rating_system_id: UUID | None,
    as_of: date,
    staged: list[StagedEstablishment],
    raw_ids: dict[str, int],
    link_only: bool = False,
) -> dict[str, int]:
    links = {
        r["source_business_id"]: r["establishment_id"]
        for r in await conn.fetch(
            "select source_business_id, establishment_id from establishment_source_link "
            "where source_id = $1",
            source_id,
        )
    }
    taken = {
        r["public_id"]
        for r in await conn.fetch(
            "select public_id from establishment union select public_id from establishment_alias"
        )
    }

    est_rows, insp_rows, viol_rows = [], [], []
    skipped = 0
    for e in staged:
        eid = links.get(e.source_business_id)
        pid = None
        if eid is None and link_only:
            skipped += 1
            continue
        if eid is None:
            eid = uuid.uuid4()
            pid = public_id(jurisdiction_slug, e.source_business_id, taken)
            taken.add(pid)
        dates = [i.inspection_date for i in e.inspections]
        est_rows.append(
            (
                e.source_business_id, eid, pid, e.name, normalize_name(e.name),
                display_name(e.name), e.address_line1, e.locality, e.region, e.postal_code,
                e.country_code, e.establishment_type, e.native_type, e.risk_level,
                e.native_risk_category, json.dumps(e.native_attributes, sort_keys=True),
                _ts(min(dates)) if dates else None, _ts(max(dates)) if dates else None,
                e.published_rating,
            )
        )  # fmt: skip
        for i in e.inspections:
            insp_rows.append(
                (
                    e.source_business_id, i.source_inspection_id, i.inspection_date,
                    i.inspection_type, i.native_inspection_type, i.score, i.score_direction,
                    i.red_points, i.blue_points, i.native_result, i.result_normalized,
                    i.closed_business, sorted(raw_ids[r] for r in i.record_ids),
                    i.red_points_low, i.red_points_high, i.blue_points_worked_out,
                )
            )  # fmt: skip
            for v in i.violations:
                viol_rows.append(
                    (
                        i.source_inspection_id, v.source_violation_id, v.native_code,
                        v.severity, v.points, v.original_text, raw_ids[v.record_id],
                    )
                )  # fmt: skip

    await _temp(conn, "stg_est", _EST_COLS, est_rows)
    await _temp(conn, "stg_insp", _INSP_COLS, insp_rows)
    await _temp(conn, "stg_viol", _VIOL_COLS, viol_rows)
    counts: dict[str, int] = {}
    if link_only:
        counts["establishments_skipped"] = skipped

    counts["establishments_new"] = _n(
        await conn.execute(
            """
            insert into establishment (id, public_id, jurisdiction_id, name, name_normalized,
              display_name, address_line1, locality, region, postal_code, country_code,
              establishment_type, native_type, risk_level, native_risk_category,
              native_attributes, first_seen_at, last_seen_at)
            select establishment_id, public_id, $1, name, name_normalized, display_name,
              address_line1, locality, region, postal_code, country_code, establishment_type,
              native_type, risk_level, native_risk_category, native_attributes, first_seen,
              last_seen
            from stg_est where public_id is not null
            """,
            jurisdiction_id,
        )
    )
    await conn.execute(
        """
        insert into establishment_source_link (establishment_id, source_id, source_business_id,
          match_method)
        select establishment_id, $1, business_id, 'source_id' from stg_est
        where public_id is not null
        on conflict do nothing
        """,
        source_id,
    )
    counts["establishments_updated"] = _n(
        await conn.execute(_SEEN_ONLY if link_only else _UPDATE_EST)
    )

    full_list = await conn.fetchval("select full_list from source where id = $1", source_id)
    if full_list and not link_only:
        counts |= await _mark_listed(conn, source_id)

    rows = await conn.fetch(
        """
        insert into inspection as i (establishment_id, source_id, source_inspection_id,
          inspection_date, inspection_type, native_inspection_type, score, score_direction,
          red_points, blue_points, native_result, result_normalized, closed_business,
          raw_record_ids, red_points_low, red_points_high, blue_points_worked_out)
        select l.establishment_id, $1, s.source_inspection_id, s.inspection_date,
          s.inspection_type, s.native_inspection_type, s.score, s.score_direction, s.red_points,
          s.blue_points, s.native_result, s.result_normalized, s.closed_business,
          s.raw_record_ids, s.red_points_low, s.red_points_high, s.blue_points_worked_out
        from stg_insp s
        join establishment_source_link l
          on l.source_id = $1 and l.source_business_id = s.business_id
        on conflict (source_id, source_inspection_id) do update set
          establishment_id = excluded.establishment_id,
          inspection_date = excluded.inspection_date,
          inspection_type = excluded.inspection_type,
          native_inspection_type = excluded.native_inspection_type,
          score = excluded.score, score_direction = excluded.score_direction,
          red_points = excluded.red_points, blue_points = excluded.blue_points,
          native_result = excluded.native_result,
          result_normalized = excluded.result_normalized,
          closed_business = excluded.closed_business,
          raw_record_ids = excluded.raw_record_ids,
          red_points_low = excluded.red_points_low, red_points_high = excluded.red_points_high,
          blue_points_worked_out = excluded.blue_points_worked_out
        where (i.establishment_id, i.inspection_date, i.inspection_type,
               i.native_inspection_type, i.score, i.score_direction, i.red_points,
               i.blue_points, i.native_result, i.result_normalized, i.closed_business,
               i.raw_record_ids, i.red_points_low, i.red_points_high,
               i.blue_points_worked_out)
          is distinct from
              (excluded.establishment_id, excluded.inspection_date, excluded.inspection_type,
               excluded.native_inspection_type, excluded.score, excluded.score_direction,
               excluded.red_points, excluded.blue_points, excluded.native_result,
               excluded.result_normalized, excluded.closed_business, excluded.raw_record_ids,
               excluded.red_points_low, excluded.red_points_high,
               excluded.blue_points_worked_out)
        returning (xmax = 0) as inserted
        """,
        source_id,
    )
    counts["inspections_new"] = sum(r["inserted"] for r in rows)
    counts["inspections_updated"] = len(rows) - counts["inspections_new"]

    rows = await conn.fetch(
        """
        insert into violation as v (inspection_id, source_violation_id, native_code, severity,
          points, original_text, raw_record_id)
        select i.id, s.source_violation_id, s.native_code, s.severity, s.points,
          s.original_text, s.raw_record_id
        from stg_viol s
        join inspection i on i.source_id = $1 and i.source_inspection_id = s.source_inspection_id
        on conflict (inspection_id, source_violation_id) do update set
          native_code = excluded.native_code, severity = excluded.severity,
          points = excluded.points, original_text = excluded.original_text,
          raw_record_id = excluded.raw_record_id
        where (v.native_code, v.severity, v.points, v.original_text, v.raw_record_id)
          is distinct from (excluded.native_code, excluded.severity, excluded.points,
                            excluded.original_text, excluded.raw_record_id)
        returning (xmax = 0) as inserted
        """,
        source_id,
    )
    counts["violations_new"] = sum(r["inserted"] for r in rows)
    counts["violations_updated"] = len(rows) - counts["violations_new"]
    counts["violations_removed"] = _n(
        await conn.execute(
            """
            delete from violation v
            using inspection i, stg_insp si
            where v.inspection_id = i.id and i.source_id = $1
              and si.source_inspection_id = i.source_inspection_id
              and not exists (
                select 1 from stg_viol s
                where s.source_inspection_id = i.source_inspection_id
                  and s.source_violation_id = v.source_violation_id)
            """,
            source_id,
        )
    )

    counts["published_ratings_new"] = 0
    if rating_system_id is not None:
        counts["published_ratings_new"] = _n(
            await conn.execute(
                """
                insert into native_rating (establishment_id, rating_system_id, origin, as_of,
                  value, value_rank)
                select l.establishment_id, $1, 'published', $2, s.published_rating,
                  (select (lb ->> 'rank')::int
                   from rating_system rs, jsonb_array_elements(rs.labels) lb
                   where rs.id = $1 and lb ->> 'value' = s.published_rating)
                from stg_est s
                join establishment_source_link l
                  on l.source_id = $3 and l.source_business_id = s.business_id
                left join lateral (
                  select n.value from native_rating n
                  where n.establishment_id = l.establishment_id and n.rating_system_id = $1
                    and n.origin = 'published'
                  order by n.as_of desc limit 1
                ) cur on true
                -- An empty rating means the source shows none now. It takes the place of an
                -- older one, and isn't worth a row when there never was one.
                where s.published_rating is not null
                  and s.published_rating is distinct from coalesce(cur.value, '')
                on conflict (establishment_id, rating_system_id, origin, as_of)
                  do update set value = excluded.value, value_rank = excluded.value_rank
                """,
                rating_system_id,
                as_of,
                source_id,
            )
        )
    return counts


async def _mark_listed(conn: asyncpg.Connection, source_id: UUID) -> dict[str, int]:
    """Set each place's status from whether this pull has it. Leaves permanently closed
    places alone, since that's something we were told and not a guess from the list."""
    rows = await conn.fetch(
        """
        with listed as (
          select l.establishment_id, bool_or(s.business_id is not null) as listed
          from establishment_source_link l
          left join stg_est s on s.business_id = l.source_business_id
          where l.source_id = $1
          group by 1
        )
        update establishment e set status = case when x.listed then 'active' else 'unknown' end
        from listed x
        where e.id = x.establishment_id and e.status <> 'closed_permanently'
          and e.status <> case when x.listed then 'active' else 'unknown' end
        returning x.listed
        """,
        source_id,
    )
    back = sum(r["listed"] for r in rows)
    return {"establishments_unlisted": len(rows) - back, "establishments_relisted": back}


def _ts(d: date) -> datetime:
    return datetime.combine(d, time(), tzinfo=UTC)


def _n(status: str) -> int:
    """Row count from an asyncpg status string like 'INSERT 0 12' or 'UPDATE 3'."""
    return int(status.rsplit(" ", 1)[-1])
