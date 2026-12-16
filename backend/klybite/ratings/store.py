"""Compute ratings for a jurisdiction from the database and write the results.

F12: a new as_of row is written only when the result changes. Otherwise nothing is
touched, so running twice on the same day (or on a day with no change) is a no-op.
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date
from uuid import UUID

import asyncpg

from klybite.ratings import Insp, king_placard, kly_wa

AGREEMENT_GATE = 0.90  # below this the run is marked partial (T17)


async def load_histories(
    conn: asyncpg.Connection, jurisdiction_id: UUID
) -> tuple[dict[UUID, str], set[UUID], dict[UUID, list[Insp]]]:
    """Risk level of every place, the places the source still lists, and every inspection."""
    places = await conn.fetch(
        "select id, risk_level, status from establishment where jurisdiction_id = $1",
        jurisdiction_id,
    )
    risk = {r["id"]: r["risk_level"] for r in places}
    listed = {r["id"] for r in places if r["status"] == "active"}
    histories: dict[UUID, list[Insp]] = defaultdict(list)
    for r in await conn.fetch(
        """
        select i.establishment_id, i.id, i.inspection_date, i.inspection_type, i.score,
          i.red_points, coalesce(i.closed_business, false) as closed
        from inspection i join establishment e on e.id = i.establishment_id
        where e.jurisdiction_id = $1
        """,
        jurisdiction_id,
    ):
        histories[r["establishment_id"]].append(
            Insp(
                r["id"],
                r["inspection_date"],
                r["inspection_type"],
                r["score"],
                r["red_points"],
                r["closed"],
            )
        )
    return risk, listed, histories


async def write_klybite(
    conn: asyncpg.Connection, method: str, as_of: date, results: dict[UUID, tuple]
) -> int:
    """results: establishment_id -> (tier, metric, percentile, used, confidence, override)."""
    await conn.execute("drop table if exists stg_rating")
    await conn.execute(
        """
        create temp table stg_rating (establishment_id uuid, tier text, metric numeric,
          percentile numeric, inspections_used uuid[], confidence text, override_reason text)
        on commit drop
        """
    )
    await conn.copy_records_to_table("stg_rating", records=[(k, *v) for k, v in results.items()])
    await conn.execute(
        """
        create temp table chg on commit drop as
        select s.* from stg_rating s
        left join klybite_rating k
          on k.establishment_id = s.establishment_id and k.method_version = $1 and k.is_current
        where k.establishment_id is null
           or (k.tier, k.metric, k.percentile, k.inspections_used, k.confidence,
               k.override_reason)
              is distinct from
              (s.tier, s.metric, s.percentile, s.inspections_used, s.confidence,
               s.override_reason)
        """,
        method,
    )
    await conn.execute(
        """
        update klybite_rating k set is_current = false
        from chg where k.establishment_id = chg.establishment_id and k.method_version = $1
          and k.is_current and k.as_of <> $2
        """,
        method,
        as_of,
    )
    status = await conn.execute(
        """
        insert into klybite_rating (establishment_id, method_version, as_of, tier, metric,
          percentile, inspections_used, confidence, override_reason, is_current)
        select establishment_id, $1, $2, tier, metric, percentile, inspections_used,
          confidence, override_reason, true
        from chg
        on conflict (establishment_id, method_version, as_of) do update set
          tier = excluded.tier, metric = excluded.metric, percentile = excluded.percentile,
          inspections_used = excluded.inspections_used, confidence = excluded.confidence,
          override_reason = excluded.override_reason, is_current = true
        """,
        method,
        as_of,
    )
    await conn.execute("drop table chg")
    return int(status.rsplit(" ", 1)[-1])


async def write_trends(conn: asyncpg.Connection, method: str, trends: dict[UUID, tuple]) -> int:
    """trends: establishment_id -> (compared_to, past_tier, past_metric, direction).
    A row changes only when the past tier, metric or direction changes."""
    status = await conn.execute(
        """
        insert into klybite_trend (establishment_id, method_version, compared_to, past_tier,
          past_metric, direction)
        select eid, $1, d, t, m, dir
        from unnest($2::uuid[], $3::date[], $4::text[], $5::numeric[], $6::text[])
          as r (eid, d, t, m, dir)
        on conflict (establishment_id, method_version) do update set
          compared_to = excluded.compared_to, past_tier = excluded.past_tier,
          past_metric = excluded.past_metric, direction = excluded.direction
        where (klybite_trend.past_tier, klybite_trend.past_metric, klybite_trend.direction)
          is distinct from (excluded.past_tier, excluded.past_metric, excluded.direction)
        """,
        method,
        list(trends),
        *[[v[i] for v in trends.values()] for i in range(4)],
    )
    return int(status.rsplit(" ", 1)[-1])


async def write_reproduced(
    conn: asyncpg.Connection, rating_system_id: UUID, as_of: date, values: dict[UUID, tuple]
) -> int:
    """values: establishment_id -> (value, used). Written only when the value changes."""
    rows = [(k, v, used) for k, (v, used) in values.items() if v is not None]
    status = await conn.execute(
        """
        insert into native_rating (establishment_id, rating_system_id, origin, as_of, value,
          value_rank, inspections_used)
        select r.eid, $1, 'reproduced', $2, r.value,
          (select (lb ->> 'rank')::int
           from rating_system rs, jsonb_array_elements(rs.labels) lb
           where rs.id = $1 and lb ->> 'value' = r.value),
          (select array_agg(u::uuid) from jsonb_array_elements_text(r.used) u)
        from unnest($3::uuid[], $4::text[], $5::jsonb[]) as r (eid, value, used)
        left join lateral (
          select n.value from native_rating n
          where n.establishment_id = r.eid and n.rating_system_id = $1
            and n.origin = 'reproduced'
          order by n.as_of desc limit 1
        ) cur on true
        where cur.value is distinct from r.value
        on conflict (establishment_id, rating_system_id, origin, as_of)
          do update set value = excluded.value, value_rank = excluded.value_rank,
            inspections_used = excluded.inspections_used
        """,
        rating_system_id,
        as_of,
        [r[0] for r in rows],
        [r[1] for r in rows],
        [json.dumps([str(u) for u in r[2]]) for r in rows],
    )
    return int(status.rsplit(" ", 1)[-1])


async def rate_jurisdiction(
    conn: asyncpg.Connection,
    *,
    jurisdiction_id: UUID,
    rating_system_id: UUID | None,
    as_of: date,
    method: str = kly_wa.VERSION,
) -> tuple[dict, dict]:
    """Recompute every rating for a jurisdiction. Returns (counts, quality)."""
    params = kly_wa.Params.from_json(
        json.loads(
            await conn.fetchval("select params from rating_method where version = $1", method)
        )
    )
    risk, listed, histories = await load_histories(conn, jurisdiction_id)

    tiers = {
        eid: kly_wa.rate(histories.get(eid, []), lvl, as_of, params) for eid, lvl in risk.items()
    }
    # Places the source no longer lists keep their tier but aren't compared with the rest
    rated = {
        eid: t.metric for eid, t in tiers.items() if eid in listed and t.tier in kly_wa.TIER_ORDER
    }
    pct = kly_wa.percentiles(rated) if rated else {}
    results = {
        eid: (t.tier, t.metric, pct.get(eid), t.used, t.confidence, t.override_reason)
        for eid, t in tiers.items()
    }
    counts = {"klybite_ratings_written": await write_klybite(conn, method, as_of, results)}
    trends = {}
    for eid, t in tiers.items():
        then, past, direction = kly_wa.trend(histories.get(eid, []), risk[eid], t, as_of, params)
        trends[eid] = (then, past.tier, past.metric, direction)
    counts["trends_written"] = await write_trends(conn, method, trends)
    tier_counts: dict[str, int] = defaultdict(int)
    for eid in listed:
        tier_counts[tiers[eid].tier] += 1

    quality: dict = {"tiers": dict(sorted(tier_counts.items()))}
    if rating_system_id is None:
        return counts, quality

    reproduced = {
        eid: king_placard.reproduce(histories.get(eid, []), lvl, as_of) for eid, lvl in risk.items()
    }
    counts["reproduced_ratings_written"] = await write_reproduced(
        conn, rating_system_id, as_of, reproduced
    )
    published = {
        r["establishment_id"]: r["value"]
        for r in await conn.fetch(
            """
            select distinct on (establishment_id) establishment_id, value
            from native_rating where rating_system_id = $1 and origin = 'published'
            order by establishment_id, as_of desc
            """,
            rating_system_id,
        )
    }
    # Compare where King published a ranked grade and we could reproduce one. Places
    # with an unknown risk level can't be reproduced, so they're counted separately.
    graded = {eid: v for eid, v in published.items() if eid in listed and v in king_placard.RANKED}
    compared = {eid: v for eid, v in graded.items() if reproduced.get(eid, (None,))[0]}
    agree = sum(reproduced[eid][0] == v for eid, v in compared.items())
    agreement = agree / len(compared) if compared else None
    quality["published_agreement"] = None if agreement is None else round(agreement, 4)
    quality["published_compared"] = len(compared)
    quality["published_not_reproducible"] = len(graded) - len(compared)
    quality["agreement_gate_passed"] = agreement is None or agreement >= AGREEMENT_GATE
    return counts, quality
