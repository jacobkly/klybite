"""Read endpoints, v1. Shapes follow docs/frontend-data-contract.md."""

from __future__ import annotations

import base64
import json
import re
from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from klybite import stores
from klybite.api import models as m
from klybite.api import words
from klybite.api.db import get_conn
from klybite.ingest.geocode import RESALE_LIMITED
from klybite.ingest.text import display_name
from klybite.ratings import INSP_COLUMNS, SCORED, Insp, kly_wa, routine

router = APIRouter(prefix="/v1", responses={404: {"model": m.Problem}, 422: {"model": m.Problem}})
Conn = Annotated[asyncpg.Connection, Depends(get_conn)]
METHOD = kly_wa.VERSION
SEVERITY = {"critical": "critical", "non_critical": "minor", "unknown": "unknown"}
INSPECTION_TYPE = {"consultation": "educational"}
STATUS = {"active": "open", "closed_permanently": "closed", "unknown": "unknown"}
# A county is on the site once one of its sources is active. Until then its data can be
# collected and checked, and nothing here shows it.
SHOWN = "{} in (select jurisdiction_id from source where active)"
# The places every list, map and count works with. A place the source stopped listing has
# the status `unknown`. It keeps its own page and nothing else.
OPEN = f"e.status = 'active' and {SHOWN.format('e.jurisdiction_id')}"
# A browser may show a copy this old while it gets a new one. Longer than an hour and someone who
# comes back the next day sees yesterday's map.
CACHE = "public, max-age=300, stale-while-revalidate=3600"
_CODE_PREFIX = re.compile(r"^\d{2,4}\s*-\s*")
_params: dict[str, kly_wa.Params] = {}


def _select(extra: str = "") -> str:
    return f"""
    select {extra} e.id, e.public_id, e.name, e.display_name, e.address_line1, e.locality,
      e.postal_code, st_y(e.geom::geometry) as lat, st_x(e.geom::geometry) as lng,
      e.geocode_source,
      e.establishment_type, e.risk_level, e.native_attributes, e.status, e.phone,
      e.jurisdiction_id, e.name_normalized, ju.slug as j_slug, ju.name as j_name,
      ju.admin_area as j_short,
      (e.first_seen_at at time zone 'UTC')::date as first_inspection_date,
      (e.last_seen_at at time zone 'UTC')::date as last_inspection_date,
      k.tier, k.metric, k.percentile, k.confidence, k.override_reason, k.as_of as k_as_of,
      cardinality(k.inspections_used) as k_used, nullif(n.value, '') as native_label,
      n.value_rank as native_rank, n.as_of as native_as_of, n.rating_system_id,
      1 + (select count(*) from establishment o
           where {stores.same("e", "o")} and e.status = 'active' and o.id <> e.id) as permits
    from establishment e
    join jurisdiction ju on ju.id = e.jurisdiction_id
    left join klybite_rating k
      on k.establishment_id = e.id and k.is_current and k.method_version = $1
    left join lateral (
      select value, value_rank, as_of, rating_system_id from native_rating
      where establishment_id = e.id and origin = 'published'
      order by as_of desc limit 1
    ) n on true
    """


def _num(v) -> float | None:
    return None if v is None else float(v)


def _int(v) -> int | None:
    return None if v is None else int(round(v))


def _location_credit(king_gis: bool) -> str:
    """Where map coordinates come from. Shown next to the inspection source's credit."""
    king = "King County GIS address points and parcels and " if king_gis else ""
    return f"Locations from {king}the U.S. Census Bureau geocoder."


def _city(s: str | None) -> str | None:
    return display_name(s) if s else None


def jurisdiction_ref(r: asyncpg.Record) -> dict:
    return {"slug": r["j_slug"], "name": r["j_name"], "short_name": r["j_short"]}


def summary(r: asyncpg.Record) -> dict:
    loc = None
    if r["lat"] is not None:
        loc = {
            "lat": round(r["lat"], 6),
            "lng": round(r["lng"], 6),
            "source": r["geocode_source"],
        }
    out = {
        "id": r["public_id"],
        "name": r["name"],
        "display_name": r["display_name"],
        "address": {
            "line1": r["address_line1"],
            "city": _city(r["locality"]),
            "zip": r["postal_code"],
        },
        "location": loc,
        "jurisdiction": jurisdiction_ref(r),
        "type": r["establishment_type"],
        "klybite": {"tier": r["tier"], "percentile": _int(r["percentile"])},
        "native": {"label": r["native_label"], "rank": r["native_rank"]},
        "permits": r["permits"],
        "counter": _counter(r)[0] if r["permits"] > 1 else None,
        "first_inspection_date": r["first_inspection_date"],
        "last_inspection_date": r["last_inspection_date"],
    }
    if "distance_m" in r.keys():
        out["distance_m"] = _int(r["distance_m"])
    return out


def _counter(r: asyncpg.Record) -> tuple[str | None, str | None, dict]:
    """(friendly name, published name, native attributes) of one permit's counter."""
    attrs = json.loads(r["native_attributes"] or "{}")
    official = attrs.get("program_identifier")
    return stores.counter_name(r["name"], official), official, attrs


async def store_summaries(conn: asyncpg.Connection, rows: list[asyncpg.Record]) -> list[dict]:
    """Summaries with each store's counters inside, named ones first."""
    counters: dict[str, list[dict]] = {r["public_id"]: [] for r in rows}
    many = [r["public_id"] for r in rows if r["permits"] > 1]
    if many:
        for s in await conn.fetch(
            f"""
            select l.public_id as lead, x.* from establishment l
            join ({_select()} where {OPEN}) x on {stores.same("l", "x")}
            where l.public_id = any($2::text[])
            """,
            METHOD,
            many,
        ):
            name, official, attrs = _counter(s)
            counters[s["lead"]].append(
                {
                    "id": s["public_id"],
                    "name": name,
                    "official_name": official,
                    "type": s["establishment_type"],
                    "seating": attrs.get("seating_range"),
                    "klybite": {"tier": s["tier"], "percentile": _int(s["percentile"])},
                    "native": {"label": s["native_label"], "rank": s["native_rank"]},
                    "last_inspection_date": s["last_inspection_date"],
                }
            )
    for found in counters.values():
        found.sort(key=lambda c: (c["name"] is None, (c["name"] or "").lower(), c["id"]))
    return [summary(r) | {"counters": counters[r["public_id"]]} for r in rows]


async def _sources(conn: asyncpg.Connection, jurisdiction_id: UUID | None = None) -> list[dict]:
    rows = await conn.fetch(
        """
        select s.slug, s.attribution_text, coalesce(s.terms_url, s.base_url) as url,
          s.attribution_url, s.last_success_at, s.last_source_data_at, s.jurisdiction_id,
          coalesce((s.capabilities ->> 'closures')::boolean, true) as closures,
          coalesce((s.capabilities ->> 'short_history')::boolean, false) as short_history,
          case
            when s.last_success_at is null then 'never_ingested'
            when s.last_success_at < now() - interval '2 days' then 'ingest_behind'
            when s.last_source_data_at < now() - s.expected_update_interval
              then 'source_not_updating'
          end as stale_reason
        from source s
        where s.active and ($1::uuid is null or s.jurisdiction_id = $1)
        order by s.slug
        """,
        jurisdiction_id,
    )
    return [dict(r) for r in rows]


def _source_info(s: dict) -> dict:
    keys = ("slug", "attribution_text", "url", "last_success_at", "last_source_data_at")
    return {
        **{k: s[k] for k in keys},
        "short_history": s["short_history"],
        "stale": s["stale_reason"] is not None,
        "stale_reason": s["stale_reason"],
    }


def _loaded(sources: list[dict]) -> list[dict]:
    """The sources with data behind them. A new one has none until its first run ends."""
    return [s for s in sources if s["last_success_at"]]


def _closures(sources: list[dict], n: int) -> int | None:
    """A count of closures, or null when a source here doesn't publish them. 0 would claim
    there weren't any."""
    return n if all(s["closures"] for s in sources) else None


def _meta(sources: list[dict]) -> dict:
    return {
        "generated_at": datetime.now(UTC),
        "method_version": METHOD,
        "attribution": " / ".join(dict.fromkeys(s["attribution_text"] for s in _loaded(sources))),
    }


async def _params_for(conn: asyncpg.Connection, version: str) -> kly_wa.Params:
    if version not in _params:
        raw = await conn.fetchval("select params from rating_method where version = $1", version)
        _params[version] = kly_wa.Params.from_json(json.loads(raw))
    return _params[version]


async def _place_row(conn: asyncpg.Connection, pid: str) -> asyncpg.Record:
    row = await conn.fetchrow(
        _select()
        + f"""
        where (e.public_id = $2
           or e.id = (select establishment_id from establishment_alias where public_id = $2))
          and {SHOWN.format("e.jurisdiction_id")}
        """,
        METHOD,
        pid,
    )
    if row is None:
        raise HTTPException(404, f"No place with id {pid}")
    return row


# --- jurisdictions -----------------------------------------------------------------


@router.get("/jurisdictions", response_model=m.JurisdictionList, tags=["jurisdictions"])
async def jurisdictions(conn: Conn, response: Response) -> dict:
    """Every jurisdiction we cover, with its official rating system, how strict its
    inspections look, and how fresh each source is."""
    sources = await _sources(conn)
    out = []
    for j in await conn.fetch("select * from jurisdiction order by slug"):
        js = [s for s in sources if s["jurisdiction_id"] == j["id"]]
        if not js:  # collected, but not shown yet
            continue
        rs = await conn.fetchrow(
            """
            select rs.code, rs.kind, rs.labels, rs.source_url from rating_system rs
            join source s on s.native_rating_system_id = rs.id
            where s.jurisdiction_id = $1 and s.active order by s.slug limit 1
            """,
            j["id"],
        )
        stats = await conn.fetchrow(
            f"""
            select count(*) as places,
              count(*) filter (where k.tier in ('A', 'B', 'C', 'D')) as rated
            from establishment e
            left join klybite_rating k
              on k.establishment_id = e.id and k.is_current and k.method_version = $2
            where e.jurisdiction_id = $1 and {OPEN}
            """,
            j["id"],
            METHOD,
        )
        strict = await conn.fetchrow(
            f"""
            select count(*) as n, avg(v.n) as avg_v, avg(v.crit) as avg_c,
              -- Leaving out the ones with unclear points would make the average look better
              case when not coalesce(bool_or(i.red_points_low <> i.red_points_high), false)
                then avg(coalesce(i.red_points, i.red_points_low)) end as avg_red,
              avg((coalesce(i.red_points, i.red_points_low) = 0)::int) as zero_red
            from inspection i
            join establishment e on e.id = i.establishment_id
            left join lateral (
              select count(*) as n, count(*) filter (where severity = 'critical') as crit
              from violation where inspection_id = i.id
            ) v on true
            where e.jurisdiction_id = $1 and i.inspection_type = 'routine'
              and {SCORED}
              and i.inspection_date >= (now() at time zone $2)::date - interval '24 months'
            """,
            j["id"],
            j["timezone"],
        )
        out.append(
            {
                "slug": j["slug"],
                "name": j["name"],
                "short_name": j["admin_area"],
                "country_code": j["country_code"],
                "timezone": j["timezone"],
                "rating_system": rs
                and {
                    "code": rs["code"],
                    "kind": rs["kind"],
                    "labels": json.loads(rs["labels"]),
                    "source_url": rs["source_url"],
                },
                "places": stats["places"],
                "rated_places": stats["rated"],
                "strictness": {
                    "window": "24 months",
                    "routine_inspections": strict["n"],
                    "avg_violations": _round(strict["avg_v"], 2),
                    "avg_critical_violations": _round(strict["avg_c"], 2),
                    "avg_red_points": _round(strict["avg_red"], 2),
                    "share_zero_red": _round(strict["zero_red"], 3),
                },
                "publishes_closures": all(s["closures"] for s in js),
                "sources": [_source_info(s) for s in js],
            }
        )
    response.headers["Cache-Control"] = CACHE
    return {"data": out, "meta": _meta(sources)}


def _round(v, n: int) -> float | None:
    return None if v is None else round(float(v), n)


# --- pins ----------------------------------------------------------------------------


@router.get("/pins", response_model=m.Pins, tags=["map"])
async def all_pins(conn: Conn, response: Response) -> dict:
    """Every place with coordinates, in every jurisdiction. Rows are the same as
    `/pins/{jurisdiction}`."""
    return await _pins(conn, response, None)


@router.get("/pins/{jurisdiction}", response_model=m.Pins, tags=["map"])
async def pins(jurisdiction: str, conn: Conn, response: Response) -> dict:
    """Every place with coordinates, as compact rows for the map. Leaves out places the
    health department no longer lists.

    `flags` is a bitmask: 1 = closed by the health department in the last 90 days,
    2 = permanently closed. `native_rank` is 0 when the official label has no rank, and
    `native_label` has the label then. It's null for the rest, to keep the rows small.
    """
    jid = await conn.fetchval(
        f"select id from jurisdiction where slug = $1 and {SHOWN.format('id')}", jurisdiction
    )
    if jid is None:
        raise HTTPException(404, f"No jurisdiction {jurisdiction}")
    return await _pins(conn, response, jid)


async def _pins(conn: asyncpg.Connection, response: Response, jid: UUID | None) -> dict:
    rows = await conn.fetch(
        f"""
        select e.public_id, round(st_y(e.geom::geometry)::numeric, 5)::float8 as lat,
          round(st_x(e.geom::geometry)::numeric, 5)::float8 as lng,
          coalesce(k.tier, 'UNRATED') as tier, coalesce(n.value_rank, 0) as native_rank,
          (case when exists (
             select 1 from inspection i where i.establishment_id = e.id and i.closed_business
               and i.inspection_date >= (now() at time zone j.timezone)::date - 90)
           then 1 else 0 end)
          | (case when e.status = 'closed_permanently' then 2 else 0 end) as flags,
          e.establishment_type, j.slug,
          case when n.value_rank is null then nullif(n.value, '') end as native_label
        from establishment e
        join jurisdiction j on j.id = e.jurisdiction_id
        left join klybite_rating k
          on k.establishment_id = e.id and k.is_current and k.method_version = $1
        left join lateral (
          select value, value_rank from native_rating
          where establishment_id = e.id and origin = 'published'
          order by as_of desc limit 1
        ) n on true
        where ($2::uuid is null or e.jurisdiction_id = $2)
          and e.geom is not null and e.status <> 'unknown'
          and {SHOWN.format("e.jurisdiction_id")}
        order by e.public_id
        """,
        METHOD,
        jid,
    )
    king_gis = await conn.fetchval(
        "select exists (select 1 from establishment e where ($1::uuid is null "
        "or e.jurisdiction_id = $1) and e.geocode_source = any($2::text[]) "
        f"and {SHOWN.format('e.jurisdiction_id')})",
        jid,
        list(RESALE_LIMITED),
    )
    sources = _loaded(await _sources(conn, jid))
    response.headers["Cache-Control"] = CACHE
    return {
        "fields": [
            "id",
            "lat",
            "lng",
            "tier",
            "native_rank",
            "flags",
            "type",
            "jurisdiction",
            "native_label",
        ],
        "rows": [list(r.values()) for r in rows],
        "count": len(rows),
        "generated_at": datetime.now(UTC),
        "method_version": METHOD,
        "attribution": f"{_meta(sources)['attribution']} {_location_credit(king_gis)}",
    }


# --- search --------------------------------------------------------------------------


_STREET = "regexp_replace(lower(coalesce(e.address_line1, '')), '[^a-z0-9]+', ' ', 'g')"
_NAME_STREET = f"(e.name_normalized || ' ' || {_STREET})"
_ANYWHERE = f"({_NAME_STREET} || ' ' || lower(concat_ws(' ', e.locality, e.postal_code)))"


def _matches(nq: str) -> list[tuple[str, list]]:
    """Ways to match a search, from exact to loose, with what each one needs from $6 on. The
    first that finds something is the answer, so a clear match doesn't come with fifty
    others that only look like it. $2 is the whole search."""
    split = words.words(nq)
    typos = [w for w in split if words.spelled(w)]
    ways = [
        (  # As typed, or every word somewhere. A city or ZIP code alone isn't enough
            f"""(e.name_normalized like '%' || $2 || '%' or {_STREET} like '%' || $2 || '%'
              or ({_ANYWHERE} ~ all($6::text[]) and {_NAME_STREET} ~ any($6::text[])))""",
            [[words.pattern(w) for w in split]],
        )
    ]
    if typos and len(split) > 1:  # Every word, with typos in the name
        ways.append(
            (
                f"""{_ANYWHERE} ~ all($6::text[]) and not exists (
                  select 1 from unnest($7::text[], $8::text[]) t(word, pattern)
                  where word_similarity(t.word, e.name_normalized) < 0.5
                    and {_ANYWHERE} !~ t.pattern)
                and exists (select 1 from unnest($7::text[]) t(word)
                  where word_similarity(t.word, e.name_normalized) >= 0.5)""",
                [
                    [words.pattern(w) for w in split if w not in typos],
                    typos,
                    [words.pattern(w) for w in typos],
                ],
            )
        )
    return [*ways, ("e.name_normalized % $2", [])]


@router.get("/search", response_model=m.SearchEnvelope, tags=["places"])
async def search(
    conn: Conn,
    response: Response,
    q: Annotated[str, Query(min_length=1, max_length=100)],
    lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lng: Annotated[float | None, Query(ge=-180, le=180)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> dict:
    """Search the places the health department still lists by name, street, or both, like
    `mcdonald's 320th`. A city or ZIP code narrows it down. Without a match for every word it
    looks for typos, then for similar names. Sorted by match, then distance when you send
    `lat` and `lng`. A store whose counters each have a permit shows once, with its counters
    inside."""
    if (lat is None) != (lng is None):
        raise HTTPException(422, "Send both lat and lng, or neither")
    nq = words.clean(q)
    rows = []
    for where, args in _matches(nq) if nq else ():
        rows = await conn.fetch(
            _select(
                """
                case when $3::float8 is null or e.geom is null then null
                  else st_distance(e.geom, st_setsrid(st_makepoint($4, $3), 4326)::geography, false)
                end as distance_m,
                """
            )
            + f"""
            where {OPEN} and {stores.lead()} and {where}
            order by (e.name_normalized like $2 || '%') desc,
              round(similarity(e.name_normalized, $2)::numeric, 1) desc,
              distance_m nulls last, e.name_normalized, e.public_id
            limit $5
            """,
            METHOD,
            nq,
            lat,
            lng,
            limit,
            *args,
        )
        if rows:
            break
    response.headers["Cache-Control"] = CACHE
    return {
        "data": await store_summaries(conn, rows),
        "meta": _meta(await _sources(conn)),
        "query": q,
    }


# --- places --------------------------------------------------------------------------


@router.get("/places/{pid}/summary", response_model=m.SummaryEnvelope, tags=["places"])
async def place_summary(pid: str, conn: Conn, response: Response) -> dict:
    """The short version of a place, for map pin previews and lists."""
    row = await _place_row(conn, pid)
    response.headers["Cache-Control"] = CACHE
    [data] = await store_summaries(conn, [row])
    return {"data": data, "meta": _meta(await _sources(conn, row["jurisdiction_id"]))}


LOCAL_RADIUS_M = 500
LOCAL_MIN_RATED = 5


async def _local_context(conn: asyncpg.Connection, r: asyncpg.Record) -> dict | None:
    """The tier mix of open places within LOCAL_RADIUS_M, so a page can say "A, but most
    places around it are C or D"."""
    if r["lat"] is None:
        return None
    s = await conn.fetchrow(
        f"""
        select count(*) as places,
          count(*) filter (where k.tier in ('A', 'B', 'C', 'D')) as rated,
          avg(k.metric) filter (where k.tier in ('A', 'B', 'C', 'D')) as avg_metric,
          count(*) filter (where k.tier = 'A') as a, count(*) filter (where k.tier = 'B') as b,
          count(*) filter (where k.tier = 'C') as c, count(*) filter (where k.tier = 'D') as d,
          count(*) filter (where k.tier = 'NEW') as new,
          count(*) filter (where k.tier is null or k.tier = 'UNRATED') as unrated
        from establishment e
        left join klybite_rating k
          on k.establishment_id = e.id and k.is_current and k.method_version = $1
        where e.geom is not null and e.id <> $4 and {OPEN}
          and st_dwithin(e.geom, st_setsrid(st_makepoint($3, $2), 4326)::geography, $5)
        """,
        METHOD,
        r["lat"],
        r["lng"],
        r["id"],
        LOCAL_RADIUS_M,
    )
    enough = s["rated"] >= LOCAL_MIN_RATED
    return {
        "radius_m": LOCAL_RADIUS_M,
        "places": s["places"],
        "rated": s["rated"],
        "avg_metric": _round(s["avg_metric"], 2) if enough else None,
        "tier_counts": {
            "A": s["a"],
            "B": s["b"],
            "C": s["c"],
            "D": s["d"],
            "NEW": s["new"],
            "UNRATED": s["unrated"],
        },  # fmt: skip
        "enough_data": enough,
    }


@router.get("/places/{pid}", response_model=m.PlaceEnvelope, tags=["places"])
async def place(pid: str, conn: Conn, response: Response) -> dict:
    """Everything about one place: both ratings, how they were worked out, the trend,
    its chain, and where the data came from. Inspections are paged separately."""
    from klybite.api import chains  # imports this module

    r = await _place_row(conn, pid)
    sources = await _sources(conn, r["jurisdiction_id"])
    history = [
        Insp(*x)
        for x in await conn.fetch(
            f"select {INSP_COLUMNS} from inspection i where i.establishment_id = $1",
            r["id"],
        )
    ]
    [data] = await store_summaries(conn, [r])
    attrs = json.loads(r["native_attributes"] or "{}")

    native = None
    if r["native_label"] is not None:
        rs = await conn.fetchrow(
            "select code, labels from rating_system where id = $1", r["rating_system_id"]
        )
        labels = {lb["value"]: lb for lb in json.loads(rs["labels"])}
        reproduced = await conn.fetchval(
            "select value from native_rating where establishment_id = $1 "
            "and rating_system_id = $2 and origin = 'reproduced' order by as_of desc limit 1",
            r["id"],
            r["rating_system_id"],
        )
        native = {
            "system": rs["code"],
            "value": r["native_label"],
            "label": labels.get(r["native_label"], {}).get("label", r["native_label"]),
            "rank": r["native_rank"],
            "origin": "published",
            "as_of": r["native_as_of"],
            "reproduced": reproduced,
        }

    klybite = trend = None
    if r["tier"] is not None:
        klybite = {
            "tier": r["tier"],
            "metric": _num(r["metric"]),
            "metric_label": "avg red points",
            "inspections_used": r["k_used"] or 0,
            "confidence": r["confidence"],
            "override_reason": r["override_reason"],
            "percentile": _int(r["percentile"]),
            "percentile_scope": "rated places in the same jurisdiction, last 24 months",
            "method_version": METHOD,
            "as_of": r["k_as_of"],
        }
        p = await _params_for(conn, METHOD)
        trend = _trend(history, r["risk_level"], r["k_as_of"], p)

    loc = data["location"]
    official = next((s["attribution_url"] for s in sources if s["attribution_url"]), None)
    data |= {
        "risk_level": r["risk_level"],
        "seating": attrs.get("seating_range"),
        "status": STATUS.get(r["status"], "unknown"),
        "phone": r["phone"],
        "native_rating": native,
        "klybite_rating": klybite,
        "trend": trend,
        "counts": {
            "inspections": len(history),
            "routine": sum(i.type == "routine" for i in history),
            "closures": _closures(sources, sum(i.closed for i in history)),
        },
        "chain": await chains.brief(conn, r["id"]),
        "area": {"zip": r["postal_code"], "city": _city(r["locality"])},
        "local_context": await _local_context(conn, r),
        "source": _source_info(sources[0]),
        "links": {
            "share": f"https://klybite.com/r/{r['public_id']}",
            "google_maps": loc
            and f"https://www.google.com/maps/dir/?api=1&destination={loc['lat']:.6f},{loc['lng']:.6f}",
            "apple_maps": loc
            and f"https://maps.apple.com/directions?destination={loc['lat']:.6f},{loc['lng']:.6f}",
            "official": official,
        },
    }
    response.headers["Cache-Control"] = CACHE
    return {"data": data, "meta": _meta(sources)}


def _trend(history: list[Insp], risk: str, as_of: date, p: kly_wa.Params) -> dict:
    """Current average vs 12 months ago, plus the tier after each routine inspection in
    the last 3 years."""
    current = kly_wa.rate(history, risk, as_of, p)
    then, _, direction = kly_wa.trend(history, risk, current, as_of, p)
    start = kly_wa.months_ago(as_of, 36)
    changed = {i.date for i in routine(history)} | kly_wa.missing_points(history)
    changed |= {i.date for i in history if i.type == "routine" and i.red_low is not None}
    days = sorted({d for d in changed if start <= d < as_of} | {as_of})
    points = []
    for d in days:
        t = kly_wa.rate(history, risk, d, p)
        points.append({"as_of": d, "tier": t.tier, "metric": _num(t.metric)})
    return {"direction": direction, "compared_to": then, "history": points}


def _encode_cursor(d: date, sid: str) -> str:
    raw = json.dumps({"d": d.isoformat(), "i": sid}, separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> tuple[date, str]:
    try:
        raw = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        return date.fromisoformat(raw["d"]), str(raw["i"])
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(422, "Bad cursor") from e


@router.get("/places/{pid}/inspections", response_model=m.InspectionPage, tags=["places"])
async def inspections(
    pid: str,
    conn: Conn,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: str | None = None,
) -> dict:
    """Inspections newest first, each with its violations. Pass `next_cursor` back as
    `cursor` for the next page."""
    r = await _place_row(conn, pid)
    args: list = [r["id"], limit + 1]
    where = ""
    if cursor:
        args += list(_decode_cursor(cursor))
        where = "and (inspection_date, source_inspection_id) < ($3, $4)"
    rows = await conn.fetch(
        f"""
        select id, source_inspection_id, inspection_date, inspection_type,
          native_inspection_type, score, score_direction, red_points, blue_points,
          result_normalized, native_result, closed_business
        from inspection where establishment_id = $1 {where}
        order by inspection_date desc, source_inspection_id desc
        limit $2
        """,
        *args,
    )
    more = len(rows) > limit
    rows = rows[:limit]
    viols: dict[UUID, list[dict]] = {i["id"]: [] for i in rows}
    for v in await conn.fetch(
        """
        select v.inspection_id, v.native_code, v.severity, v.points, v.original_text,
          c.code_set, c.category, t.plain_title, t.plain_explanation
        from violation v
        left join violation_code c on c.id = v.violation_code_id
        left join violation_code_text t on t.violation_code_id = v.violation_code_id
          and t.locale = 'en-US' and t.review_status = 'approved'
        where v.inspection_id = any($1::uuid[])
        order by (v.severity = 'critical') desc, v.points desc nulls last, v.native_code,
          v.source_violation_id
        """,
        list(viols),
    ):
        text = v["original_text"]
        if v["native_code"]:
            text = _CODE_PREFIX.sub("", text, count=1)
        plain = None
        if v["plain_title"] or v["plain_explanation"]:
            plain = {"title": v["plain_title"], "explanation": v["plain_explanation"]}
        viols[v["inspection_id"]].append(
            {
                "code": v["native_code"],
                "code_set": v["code_set"],
                "category": v["category"],
                "severity": SEVERITY[v["severity"]],
                "points": _num(v["points"]),
                "original_text": text,
                "plain": plain,
            }
        )
    data = [
        {
            "id": i["source_inspection_id"],
            "date": i["inspection_date"],
            "type": INSPECTION_TYPE.get(i["inspection_type"], i["inspection_type"]),
            "native_type": i["native_inspection_type"],
            "score": _num(i["score"]),
            "score_direction": i["score_direction"],
            "red_points": _num(i["red_points"]),
            "blue_points": _num(i["blue_points"]),
            "result": i["result_normalized"],
            "native_result": i["native_result"],
            "closed_business": i["closed_business"],
            "violations": viols[i["id"]],
        }
        for i in rows
    ]
    nxt = None
    if more:
        nxt = _encode_cursor(rows[-1]["inspection_date"], rows[-1]["source_inspection_id"])
    response.headers["Cache-Control"] = CACHE
    return {
        "data": data,
        "next_cursor": nxt,
        "meta": _meta(await _sources(conn, r["jurisdiction_id"])),
    }
