"""Derived read endpoints: nearby, similar, areas, feeds, facets, source status and the
bulk export.

Shapes follow docs/frontend-data-contract.md. Everything here is computed from the
same tables as the core endpoints, so it never disagrees with a place page.
"""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Response
from fastapi.responses import FileResponse

from klybite import export, stores
from klybite.api import models as m
from klybite.api.v1 import (
    _CODE_PREFIX,
    CACHE,
    METHOD,
    OPEN,
    SEVERITY,
    SHOWN,
    Conn,
    _city,
    _closures,
    _loaded,
    _meta,
    _place_row,
    _round,
    _select,
    _source_info,
    _sources,
    store_summaries,
    summary,
)
from klybite.ratings import SCORED

router = APIRouter(prefix="/v1", responses={404: {"model": m.Problem}, 422: {"model": m.Problem}})

SIMILAR_RADIUS_M = 1500
RATED = ["A", "B", "C", "D"]
ON_SITE = SHOWN.format("e.jurisdiction_id")
TIER_RANK = "array_position(array['A','B','C','D'], {})"
Limit = Annotated[int, Query(ge=1, le=20)]


async def _jurisdiction(conn, slug: str):
    j = await conn.fetchrow(
        f"select id, timezone from jurisdiction where slug = $1 and {SHOWN.format('id')}", slug
    )
    if j is None:
        raise HTTPException(404, f"No jurisdiction {slug}")
    return j


# --- nearby and similar ----------------------------------------------------------------

# $2 lat, $3 lng of the place we start from
_ORIGIN = "st_setsrid(st_makepoint($3, $2), 4326)::geography"
# Sphere distance, the same one the <-> index order uses. The default spheroid
# distance can differ by a few meters and put a farther place first. Places at the same
# spot, like a food court, go in public ID order so the list is the same every time.
# Not another counter of the place we start from, which is $4
_ELSEWHERE = f"""e.id <> $4 and not exists (
  select 1 from establishment me where me.id = $4 and {stores.same("e", "me")})"""
DISTANCE = f"st_distance(e.geom, {_ORIGIN}, false) as distance_m,"


@router.get("/places/{pid}/nearby", response_model=m.SummaryListEnvelope, tags=["places"])
async def nearby(
    pid: str,
    conn: Conn,
    response: Response,
    limit: Limit = 5,
    type: Annotated[str | None, Query(max_length=40)] = None,
) -> dict:
    """The closest places to this one, with their ratings and distance in meters.
    Leaves out permanently closed places and ones the health department no longer lists. A
    store shows once, and never as its own neighbor. Empty when this place has no map location."""
    r = await _place_row(conn, pid)
    rows = []
    if r["lat"] is not None:
        rows = await conn.fetch(
            _select(DISTANCE)
            + f"""
            where e.geom is not null and {_ELSEWHERE} and {OPEN}
              and ($5::text is null or e.establishment_type = $5)
              and {stores.lead("and ($5::text is null or o.establishment_type = $5)")}
            order by e.geom <-> {_ORIGIN}, e.public_id
            limit $6
            """,
            METHOD,
            r["lat"],
            r["lng"],
            r["id"],
            type,
            limit,
        )
    response.headers["Cache-Control"] = CACHE
    return {
        "data": await store_summaries(conn, rows),
        "meta": _meta(await _sources(conn, r["jurisdiction_id"])),
    }


@router.get("/places/{pid}/similar", response_model=m.SimilarEnvelope, tags=["places"])
async def similar(pid: str, conn: Conn, response: Response, limit: Limit = 5) -> dict:
    """Places of the same type within 1.5 km, and the ones among them rated better."""
    r = await _place_row(conn, pid)
    same: list = []
    better: list = []
    if r["lat"] is not None:
        base = (
            _select(DISTANCE)
            + f"""
            where e.geom is not null and {_ELSEWHERE} and {OPEN}
              and e.establishment_type is not distinct from $5
              and st_dwithin(e.geom, {_ORIGIN}, {SIMILAR_RADIUS_M})
            """
        )
        args = [METHOD, r["lat"], r["lng"], r["id"], r["establishment_type"], limit]
        same = await conn.fetch(
            base
            + f"""
              and {stores.lead("and o.establishment_type is not distinct from $5")}
            order by e.geom <-> {_ORIGIN}, e.public_id limit $6
            """,
            *args,
        )

        # Better: a strictly better tier. An A place compares on red points instead.
        # A place that isn't rated yet gets A places.
        tier = r["tier"]
        if tier in RATED:
            better_tiers = RATED[: RATED.index(tier)]
        else:
            better_tiers = ["A"]
        same_tier_below = r["metric"] if tier == "A" else None
        better = await conn.fetch(
            base
            + f"""
              and (k.tier = any($7::text[]) or (k.tier = 'A' and k.metric < $8))
            order by {TIER_RANK.format("k.tier")}, k.metric, distance_m, e.public_id
            limit $6
            """,
            *args,
            better_tiers,
            same_tier_below,
        )
    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            "same_type_nearby": await store_summaries(conn, same),
            "better_nearby": [summary(x) for x in better],
        },
        "meta": _meta(await _sources(conn, r["jurisdiction_id"])),
    }


# --- areas -------------------------------------------------------------------------------


@router.get("/areas/{kind}/{key}", response_model=m.AreaEnvelope, tags=["areas"])
async def area(
    kind: Literal["city", "zip", "neighborhood", "cdp", "county"],
    key: Annotated[str, Path(max_length=60)],
    conn: Conn,
    response: Response,
) -> dict:
    """Stats for an area: tier mix, average red points against the jurisdiction most of
    its places are in, top rated places and the most common violations.

    Cities, CDPs and neighborhoods count the places inside their outline. A city with
    no outline loaded falls back to the city in the address. ZIP codes always use the
    address. `seattle`, `Seattle` and `federal-way` all work as keys."""
    from klybite.api import areas  # imports this module

    b = await areas.find(conn, kind, key)
    if kind == "zip":
        basis, value = "address", key.strip()[:5]
        cond = "left(e.postal_code, 5) = ${}"
    elif b is not None:
        basis, value = "boundary", b["id"]
        if kind == "county":
            cond = (
                "exists (select 1 from area_boundary b where b.id = ${} and "
                f"{areas.members('b')})"
            )
        else:
            cond = "st_covers((select geom from area_boundary where id = ${}), e.geom::geometry)"
    elif kind == "city":
        basis, value = "address", key.replace("-", " ").strip().upper()
        cond = "upper(e.locality) = ${}"
    else:
        raise HTTPException(404, f"No {kind} {key}")
    where = cond.format(2)  # the area value is always $2, $1 is the method version
    area_ids = f"select e.id from establishment e where {cond.format(1)} and {ON_SITE}"
    stats = await conn.fetchrow(
        f"""
        select count(*) filter (where {OPEN}) as places,
          count(*) filter (where {OPEN} and k.tier = any($3::text[])) as rated,
          avg(k.metric) filter (where {OPEN} and k.tier = any($3::text[])) as avg_metric
        from establishment e
        left join klybite_rating k
          on k.establishment_id = e.id and k.is_current and k.method_version = $1
        where {where}
        """,
        METHOD,
        value,
        RATED,
    )
    if not stats["places"]:
        raise HTTPException(404, f"No places in {kind} {key}")
    refs = await conn.fetch(
        f"""
        select j.id, j.slug, j.name, j.admin_area as short_name, j.timezone
        from jurisdiction j
        join establishment e on e.jurisdiction_id = j.id
        where {cond.format(1)} and {ON_SITE}
        group by j.id
        order by count(*) filter (where {OPEN}) desc, j.slug
        """,
        value,
    )
    jids = [r["id"] for r in refs]
    main, tz = refs[0]["id"], refs[0]["timezone"]

    tiers = await conn.fetch(
        f"""
        select coalesce(k.tier, 'UNRATED') as tier, count(*) as n
        from establishment e
        left join klybite_rating k
          on k.establishment_id = e.id and k.is_current and k.method_version = $1
        where {where} and {OPEN}
        group by 1
        """,
        METHOD,
        value,
    )
    tier_counts = {t: 0 for t in [*RATED, "NEW"]} | {t["tier"]: t["n"] for t in tiers}

    j_avg = await conn.fetchval(
        f"""
        select avg(k.metric) from klybite_rating k
        join establishment e on e.id = k.establishment_id
        where k.is_current and k.method_version = $1 and k.tier = any($2::text[])
          and e.jurisdiction_id = $3 and {OPEN}
        """,
        METHOD,
        RATED,
        main,
    )
    counts = await conn.fetchrow(
        f"""
        select
          count(*) filter (where i.inspection_type = 'routine' and {SCORED}
            and i.inspection_date >= (now() at time zone $2)::date - interval '24 months')
            as routine_24m,
          count(*) filter (where i.closed_business
            and i.inspection_date >= (now() at time zone $2)::date - interval '12 months')
            as closures_12m
        from inspection i
        where i.establishment_id in ({area_ids})
        """,
        value,
        tz,
    )
    top = await conn.fetch(
        _select()
        + f"""
        where {where} and {OPEN} and k.tier = 'A'
        order by k.metric, cardinality(k.inspections_used) desc, e.public_id
        limit 5
        """,
        METHOD,
        value,
    )
    common = await conn.fetch(
        f"""
        select v.native_code, v.severity, count(distinct v.inspection_id) as n,
          mode() within group (order by v.original_text) as text,
          min(c.category) as category
        from violation v
        join inspection i on i.id = v.inspection_id
        left join violation_code c on c.id = v.violation_code_id
        where i.establishment_id in ({area_ids}) and i.inspection_type = 'routine'
          and {SCORED}
          and i.inspection_date >= (now() at time zone $2)::date - interval '24 months'
        group by 1, 2
        order by n desc, v.native_code
        limit 5
        """,
        value,
        tz,
    )
    routine_24m = counts["routine_24m"]
    sources = [s for s in await _sources(conn) if s["jurisdiction_id"] in jids]
    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            "kind": kind,
            "key": value if kind == "zip" else b["key"] if b else areas.slug(value),
            "name": b["name"] if b else value if kind == "zip" else _city(value),
            "basis": basis,
            "has_boundary": b is not None,
            "places": stats["places"],
            "rated": stats["rated"],
            "tier_counts": tier_counts,
            "avg_metric": _round(stats["avg_metric"], 2)
            if stats["rated"] >= areas.MIN_RATED_FOR_AVG
            else None,
            "jurisdiction_avg_metric": _round(j_avg, 2),
            "jurisdictions": [dict(x) for x in refs],
            "routine_inspections_24m": routine_24m,
            "closures_12m": _closures(sources, counts["closures_12m"]),
            "top_rated": [summary(x) for x in top],
            "common_violations": [
                {
                    "code": v["native_code"],
                    "category": v["category"],
                    "severity": SEVERITY[v["severity"]],
                    "text": _CODE_PREFIX.sub("", v["text"], count=1),
                    "share_of_inspections": round(v["n"] / routine_24m, 3) if routine_24m else 0,
                }
                for v in common
            ],
        },
        "meta": _meta(sources),
    }


# --- feeds -------------------------------------------------------------------------------


@router.get("/feeds", response_model=m.FeedsEnvelope, tags=["discover"])
async def feeds(
    conn: Conn, response: Response, jurisdiction: str | None = None, limit: Limit = 10
) -> dict:
    """Recently inspected places, recent closures by the health department, and the
    biggest improvements over the last 12 months. Leave out `jurisdiction` for all of
    them together.

    Recently inspected skips inspections the county dated in the future, so
    `last_inspection_date` there is the latest one up to today. Within a day, places
    with a Klybite tier come first. An inspector often sees every counter of a store in one
    visit, so a store shows once there."""
    jid = (await _jurisdiction(conn, jurisdiction))["id"] if jurisdiction else None
    here = "($2::uuid is null or {}.jurisdiction_id = $2)"
    today = "(now() at time zone j2.timezone)::date"
    args = (METHOD, jid, limit)

    recent = await conn.fetch(
        _select("x.latest,")
        + f"""
        join (
          select i.establishment_id, max(i.inspection_date) as latest,
            max(i.inspection_date) filter (where i.inspection_type = 'routine') as d,
            row_number() over (
              partition by e2.jurisdiction_id, {stores.key("e2")}
              order by max(i.inspection_date) filter (where i.inspection_type = 'routine')
                desc nulls last, e2.public_id) as in_store
          from inspection i join establishment e2 on e2.id = i.establishment_id
          join jurisdiction j2 on j2.id = e2.jurisdiction_id
          where {here.format("e2")} and e2.status = 'active'
            and i.inspection_date between {today} - 60 and {today}
          group by i.establishment_id, e2.id
        ) x on x.establishment_id = e.id
        where {OPEN} and x.d is not null and x.in_store = 1
        order by x.d desc, (k.tier = any(array['A','B','C','D'])) is true desc, e.public_id
        limit $3
        """,
        *args,
    )
    closures = await conn.fetch(
        _select("c.closed_on,")
        + f"""
        join (
          select i.establishment_id, max(i.inspection_date) as closed_on
          from inspection i join establishment e2 on e2.id = i.establishment_id
          join jurisdiction j2 on j2.id = e2.jurisdiction_id
          where {here.format("e2")} and i.closed_business
            and i.inspection_date between {today} - 90 and {today}
          group by 1
        ) c on c.establishment_id = e.id
        where {OPEN}
        order by c.closed_on desc, e.public_id
        limit $3
        """,
        *args,
    )
    improved = await conn.fetch(
        _select("t.past_tier, t.compared_to,")
        + f"""
        join klybite_trend t on t.establishment_id = e.id and t.method_version = $1
        where {here.format("e")} and {OPEN}
          and k.tier = any(array['A','B','C','D'])
          and t.past_tier = any(array['A','B','C','D'])
          and {TIER_RANK.format("k.tier")} < {TIER_RANK.format("t.past_tier")}
        order by {TIER_RANK.format("t.past_tier")} - {TIER_RANK.format("k.tier")} desc,
          t.past_metric - k.metric desc, e.public_id
        limit $3
        """,
        *args,
    )
    counts = await conn.fetchrow(
        f"""
        select
          (select count(distinct i.establishment_id) from inspection i
           join establishment e on e.id = i.establishment_id
           join jurisdiction j2 on j2.id = e.jurisdiction_id
           where {here.format("e")} and {OPEN} and i.closed_business
             and i.inspection_date between {today} - 30 and {today}) as closures_30d,
          (select count(*) from klybite_trend t
           join klybite_rating k on k.establishment_id = t.establishment_id
             and k.is_current and k.method_version = t.method_version
           join establishment e on e.id = t.establishment_id
           where t.method_version = $1 and {here.format("e")} and {OPEN}
             and k.tier in ('A', 'B') and t.past_tier in ('C', 'D')) as improved
        """,
        METHOD,
        jid,
    )
    sources = _loaded(await _sources(conn, jid))
    # Not every county publishes closures. The count goes with the ones that do, by name.
    publish = [s["jurisdiction_id"] for s in sources if s["closures"]]
    closures_in = await conn.fetch(
        "select slug, name, admin_area as short_name from jurisdiction "
        "where id = any($1::uuid[]) order by name, slug",
        publish,
    )
    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            "recently_inspected": [
                s | {"last_inspection_date": x["latest"]}
                for s, x in zip(await store_summaries(conn, recent), recent, strict=True)
            ],
            "recent_closures": [summary(x) | {"closed_on": x["closed_on"]} for x in closures],
            "biggest_improvements": [
                summary(x) | {"was": {"tier": x["past_tier"], "as_of": x["compared_to"]}}
                for x in improved
            ],
            "counts": {
                "closures_30d": counts["closures_30d"] if publish else None,
                "closures_in": [dict(j) for j in closures_in],
                "improved_to_a_or_b_12m": counts["improved"],
            },
        },
        "meta": _meta(sources),
    }


# --- facets ------------------------------------------------------------------------------


@router.get("/facets", response_model=m.FacetsEnvelope, tags=["map"])
async def facets(jurisdiction: str, conn: Conn, response: Response) -> dict:
    """Counts for every map filter, over the places the health department still lists."""
    j = await _jurisdiction(conn, jurisdiction)
    rows = await conn.fetch(
        f"""
        select coalesce(k.tier, 'UNRATED') as tier, nullif(n.value, '') as native,
          coalesce(e.establishment_type, 'other') as type, e.locality as city,
          li.d as last_inspected, li.closed_recently
        from establishment e
        left join klybite_rating k
          on k.establishment_id = e.id and k.is_current and k.method_version = $1
        left join lateral (
          select value from native_rating
          where establishment_id = e.id and origin = 'published'
          order by as_of desc limit 1
        ) n on true
        left join lateral (
          select max(inspection_date) as d,
            bool_or(closed_business
              and inspection_date >= (now() at time zone $3)::date - 90) as closed_recently
          from inspection where establishment_id = e.id
        ) li on true
        where e.jurisdiction_id = $2 and {OPEN}
        """,
        METHOD,
        j["id"],
        j["timezone"],
    )
    today = await conn.fetchval("select (now() at time zone $1)::date", j["timezone"])
    within = {"6m": 182, "12m": 365}
    cities = Counter(_city(r["city"]) for r in rows if r["city"])
    sources = await _sources(conn, j["id"])
    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            "tier": dict(Counter(r["tier"] for r in rows).most_common()),
            "native": dict(Counter(r["native"] or "None" for r in rows).most_common()),
            "type": dict(Counter(r["type"] for r in rows).most_common()),
            "inspected_within": {
                k: sum(
                    1
                    for r in rows
                    if r["last_inspected"] and (today - r["last_inspected"]).days <= d
                )
                for k, d in within.items()
            },
            "recent_closure": _closures(sources, sum(1 for r in rows if r["closed_recently"])),
            "city_top": dict(cities.most_common(8)),
        },
        "meta": _meta(sources),
    }


# --- status ------------------------------------------------------------------------------


@router.get("/status", response_model=m.Status, tags=["status"])
async def status(conn: Conn, response: Response) -> dict:
    """How fresh every source is and how its last ingest went. For uptime checks."""
    sources = await _sources(conn)
    slugs = {r["id"]: r["slug"] for r in await conn.fetch("select id, slug from jurisdiction")}
    runs = {
        r["slug"]: r
        for r in await conn.fetch(
            """
            select distinct on (s.slug) s.slug, r.status, r.started_at, r.finished_at, r.error
            from source_run r join source s on s.id = r.source_id
            order by s.slug, r.started_at desc
            """
        )
    }
    out = []
    for s in sources:
        run = runs.get(s["slug"])
        out.append(
            _source_info(s)
            | {
                "jurisdiction": slugs.get(s["jurisdiction_id"], ""),
                "last_run": run
                and {k: run[k] for k in ("status", "started_at", "finished_at", "error")},
            }
        )
    ok = all(not x["stale"] and (x["last_run"] or {}).get("status") != "failed" for x in out)
    response.headers["Cache-Control"] = "no-store"
    return {"ok": ok, "checked_at": datetime.now(UTC), "sources": out}


# --- bulk export -------------------------------------------------------------------------


@router.get(
    "/export/{file}",
    response_class=FileResponse,
    tags=["export"],
    responses={200: {"content": {"application/zip": {}}, "description": "The export zip"}},
)
async def bulk_export(
    file: Annotated[str, Path(pattern=r"^[a-z0-9-]+\.zip$", examples=["us-wa-king.zip"])],
) -> FileResponse:
    """Every place, inspection and violation for one jurisdiction as LIVES-style CSVs.

    Rebuilt after each ingest. Coordinates are only ones anyone may reuse (source or
    U.S. Census), so a few places have none. See the README inside.
    """
    path = export.export_dir() / file
    if not path.is_file():
        raise HTTPException(404, "There's no export for that jurisdiction yet")
    return FileResponse(
        path,
        media_type="application/zip",
        filename=file,
        # Already compressed. The identity encoding tells the gzip middleware to skip it.
        headers={"Cache-Control": "public, max-age=3600", "Content-Encoding": "identity"},
    )
