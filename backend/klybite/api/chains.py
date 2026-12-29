"""Chain endpoints: every location of a brand in one jurisdiction, compared.

Chains come from klybite/chains.py. Numbers here only count open locations, and only
rated locations (tier A to D) count toward the average and the ranks.

A location is a store. When its counters have their own permits, it stands where its lowest
letter puts it, so a clean bakery doesn't hide a deli with a D.
"""

from __future__ import annotations

from typing import Annotated, Literal

import asyncpg
from fastapi import APIRouter, HTTPException, Path, Query, Response

from klybite import stores
from klybite.api import models as m
from klybite.api.derived import OPEN, RATED, TIER_RANK
from klybite.api.v1 import (
    CACHE,
    METHOD,
    Conn,
    _meta,
    _num,
    _select,
    _sources,
    jurisdiction_ref,
    store_summaries,
)

router = APIRouter(prefix="/v1", responses={404: {"model": m.Problem}, 422: {"model": m.Problem}})

MIN_RATED = 3  # fewer rated locations than this: no average, no percentile
Slug = Annotated[str, Path(pattern=r"^[a-z0-9-]{1,80}$", examples=["starbucks"])]
JurisdictionQ = Annotated[str | None, Query(max_length=40, examples=["us-wa-king"])]

# $1 method version. Callers add a where clause and use $2 onward.
_STATS = f"""
select c.id, c.slug, c.name, c.match, c.jurisdiction_id,
  j.slug as j_slug, j.name as j_name, j.admin_area as j_short,
  count(distinct ({stores.key()})) as locations,
  count(distinct ({stores.key()})) filter (where k.tier = any(array{RATED})) as rated,
  count(e.id) as permits,
  avg(k.metric) filter (where k.tier = any(array{RATED})) as avg_metric,
  count(*) filter (where k.tier = 'A') as t_a,
  count(*) filter (where k.tier = 'B') as t_b,
  count(*) filter (where k.tier = 'C') as t_c,
  count(*) filter (where k.tier = 'D') as t_d,
  count(*) filter (where k.tier = 'NEW') as t_new,
  count(*) filter (where k.tier is null or k.tier = 'UNRATED') as t_unrated
from chain c
join jurisdiction j on j.id = c.jurisdiction_id
join chain_member cm on cm.chain_id = c.id
join establishment e on e.id = cm.establishment_id and {OPEN}
left join klybite_rating k
  on k.establishment_id = e.id and k.is_current and k.method_version = $1
"""
_GROUP = " group by c.id, j.id "


def _avg(r: asyncpg.Record) -> float | None:
    return round(float(r["avg_metric"]), 1) if r["rated"] >= MIN_RATED else None


def _chain(r: asyncpg.Record) -> dict:
    return {
        "id": r["slug"],
        "name": r["name"],
        "match": r["match"],
        "jurisdiction": jurisdiction_ref(r),
        "locations": r["locations"],
        "rated_locations": r["rated"],
        "permits": r["permits"],
        "tier_counts": {
            "A": r["t_a"],
            "B": r["t_b"],
            "C": r["t_c"],
            "D": r["t_d"],
            "NEW": r["t_new"],
            "UNRATED": r["t_unrated"],
        },
        "avg_metric": _avg(r),
    }


async def _find(conn, slug: str, jurisdiction: str | None) -> tuple[asyncpg.Record, list[dict]]:
    """The chain in the asked jurisdiction, or else the one with the most locations."""
    rows = await conn.fetch(
        _STATS + " where c.slug = $2 " + _GROUP + " order by locations desc, j.slug",
        METHOD,
        slug,
    )
    pick = next((r for r in rows if jurisdiction in (None, r["j_slug"])), None)
    if pick is None:
        where = f" in {jurisdiction}" if jurisdiction else ""
        raise HTTPException(404, f"No chain {slug}{where}")
    return pick, [jurisdiction_ref(r) for r in rows if r is not pick]


@router.get("/chains", response_model=m.ChainListEnvelope, tags=["chains"])
async def chains(
    jurisdiction: str,
    conn: Conn,
    response: Response,
    q: Annotated[str | None, Query(max_length=60)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    """Chains in a jurisdiction, most locations first. `q` filters by name."""
    needle = q.strip().lower() if q else None
    rows = await conn.fetch(
        _STATS
        + """
        where j.slug = $2
          and ($3::text is null or lower(c.name) like '%' || $3 || '%'
               or c.slug like '%' || replace($3, ' ', '-') || '%')
        """
        + _GROUP
        + " order by locations desc, c.slug limit $4 offset $5",
        METHOD,
        jurisdiction,
        needle,
        limit,
        offset,
    )
    jid = await conn.fetchval("select id from jurisdiction where slug = $1", jurisdiction)
    if jid is None:
        raise HTTPException(404, f"No jurisdiction {jurisdiction}")
    response.headers["Cache-Control"] = CACHE
    return {"data": [_chain(r) for r in rows], "meta": _meta(await _sources(conn, jid))}


# One row per store of chain $2: its lead permit (picked like stores.lead), its place in the
# ranking (null when no counter is rated) and the average red points of its rated counters.
_STORES = f"""
select *, case when low is not null then rank() over (order by low, store_metric) end
  as chain_rank
from (
  select (array_agg(e.public_id order by e.geom is null, e.public_id))[1] as lead,
    array_agg(e.id) as ids,
    max({TIER_RANK.format("k.tier")}) as low,
    avg(k.metric) filter (where k.tier = any(array{RATED})) as store_metric
  from chain_member cm
  join establishment e on e.id = cm.establishment_id and {OPEN}
  left join klybite_rating k
    on k.establishment_id = e.id and k.is_current and k.method_version = $1
  where cm.chain_id = $2
  group by {stores.key()}
) s
"""


async def _ranked(conn, chain_id, order: str, limit: int, offset: int = 0) -> list:
    return await conn.fetch(
        f"""
        select * from (
          {_select("st.chain_rank, st.store_metric,")}
          join ({_STORES}) st on st.lead = e.public_id
        ) x
        order by {order}
        limit $3 offset $4
        """,
        METHOD,
        chain_id,
        limit,
        offset,
    )


@router.get("/chains/{slug}", response_model=m.ChainEnvelope, tags=["chains"])
async def chain(slug: Slug, conn: Conn, response: Response, jurisdiction: JurisdictionQ = None):
    """A chain's locations in one jurisdiction: tier mix, average red points, how it
    compares to other chains, and its best and worst locations.

    Chains are per jurisdiction. Without `jurisdiction` you get the one with the most
    locations, and `other_jurisdictions` lists the rest."""
    r, others = await _find(conn, slug, jurisdiction)
    pct = None
    if r["rated"] >= MIN_RATED:
        pct = await conn.fetchval(
            f"""
            with avgs as (
              select cm.chain_id, avg(k.metric) as a
              from chain c
              join chain_member cm on cm.chain_id = c.id
              join establishment e on e.id = cm.establishment_id and {OPEN}
              join klybite_rating k on k.establishment_id = e.id and k.is_current
                and k.method_version = $1 and k.tier = any(array{RATED})
              where c.jurisdiction_id = $2
              group by cm.chain_id
              having count(distinct ({stores.key()})) >= {MIN_RATED}
            )
            select round(100.0 * count(*) filter (
                     where a >= (select a from avgs where chain_id = $3)) / count(*))::int
            from avgs
            """,
            METHOD,
            r["jurisdiction_id"],
            r["id"],
        )
    best = await _ranked(conn, r["id"], "chain_rank nulls last, public_id", 3)
    worst = await _ranked(conn, r["id"], "chain_rank desc nulls last, public_id", 3)
    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            **_chain(r),
            "chain_percentile": pct,
            "other_jurisdictions": others,
            "best": await store_summaries(conn, [x for x in best if x["chain_rank"]]),
            "worst": await store_summaries(conn, [x for x in worst if x["chain_rank"]]),
        },
        "meta": _meta(await _sources(conn, r["jurisdiction_id"])),
    }


@router.get("/chains/{slug}/places", response_model=m.ChainPlacesEnvelope, tags=["chains"])
async def chain_places(
    slug: Slug,
    conn: Conn,
    response: Response,
    jurisdiction: JurisdictionQ = None,
    sort: Literal["best", "worst", "name"] = "best",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    """Every open location of a chain with its rank, for a list or a map. Locations
    that aren't rated yet come last."""
    r, _ = await _find(conn, slug, jurisdiction)
    order = {
        "best": "chain_rank nulls last, public_id",
        "worst": "chain_rank desc nulls last, public_id",
        "name": "name, address_line1, public_id",
    }[sort]
    rows = await _ranked(conn, r["id"], order, limit, offset)
    response.headers["Cache-Control"] = CACHE
    return {
        "data": [
            s | {"metric": _num(x["store_metric"]), "rank": x["chain_rank"]}
            for s, x in zip(await store_summaries(conn, rows), rows, strict=True)
        ],
        "total": r["locations"],
        "meta": _meta(await _sources(conn, r["jurisdiction_id"])),
    }


async def brief(conn: asyncpg.Connection, establishment_id) -> dict | None:
    """The chain block on a place page: which chain, and where this location stands."""
    c = await conn.fetchrow(
        "select c.id, c.slug, c.name from chain c join chain_member cm on cm.chain_id = c.id "
        "where cm.establishment_id = $1",
        establishment_id,
    )
    if c is None:
        return None
    r = await conn.fetchrow(
        f"""
        with st as ({_STORES})
        select count(*) as locations, count(low) as rated,
          (select chain_rank from st where $3 = any(ids)) as chain_rank,
          (select avg(k.metric) from st, unnest(st.ids) u(id)
             join klybite_rating k on k.establishment_id = u.id and k.is_current
               and k.method_version = $1 and k.tier = any(array{RATED})) as avg_metric
        from st
        """,
        METHOD,
        c["id"],
        establishment_id,
    )
    return {
        "id": c["slug"],
        "name": c["name"],
        "locations": r["locations"],
        "rated_locations": r["rated"],
        "rank": r["chain_rank"],
        "avg_metric": _avg(r),
    }
