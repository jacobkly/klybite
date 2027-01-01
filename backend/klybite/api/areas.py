"""Area search, boundary outlines and the hex grid, all for drawing on a map.

Outlines are GeoJSON (application/geo+json) so map libraries can use them as is. Each
FeatureCollection carries a `meta` member with the attribution, which GeoJSON allows.

Which places belong to an area:
- city, cdp, neighborhood: places whose pin is inside the outline
- zip: the ZIP code in the address (a ZCTA outline only approximates a ZIP code)
- county: every place in the jurisdiction. A health district covers several counties, and
  there it's the places whose pin is inside the county
Without an outline, a city falls back to the city in the address.
"""

from __future__ import annotations

import json
import re
from typing import Annotated, Literal

import asyncpg
from fastapi import APIRouter, HTTPException, Path, Query, Response

from klybite.api import models as m
from klybite.api.derived import OPEN, RATED, _jurisdiction
from klybite.api.v1 import CACHE, METHOD, SHOWN, Conn, _meta, _sources
from klybite.ingest.boundaries import slug

router = APIRouter(prefix="/v1", responses={404: {"model": m.Problem}, 422: {"model": m.Problem}})

GEOJSON = "application/geo+json"
MIN_RATED_FOR_AVG = 3  # fewer rated places than this and an area's average is hidden
SIMPLIFY = {"low": 0.0002, "full": 0.0}  # degrees, about 20 m at King County's latitude
KINDS = ("city", "neighborhood", "cdp", "zip", "county")  # search order when names tie
Kind = Literal["city", "neighborhood", "cdp", "zip", "county"]
Key = Annotated[str, Path(max_length=60, examples=["federal-way"])]


def members(b: str = "b") -> str:
    """SQL condition: establishment `e` belongs to boundary row `b`."""
    return f"""(case {b}.kind
      when 'zip' then left(e.postal_code, 5) = {b}.key
      when 'county' then e.jurisdiction_id = {b}.jurisdiction_id
        and ({b}.jurisdiction_id not in (
               select jurisdiction_id from area_boundary where kind = 'county'
               group by jurisdiction_id having count(*) > 1)
             or st_covers({b}.geom, e.geom::geometry))
      else st_covers({b}.geom, e.geom::geometry) end)"""


def key_of(kind: str, key: str) -> str:
    """'Federal Way' and 'federal-way' are the same city. ZIPs keep five digits."""
    return key.strip()[:5] if kind == "zip" else slug(key)


async def find(conn: asyncpg.Connection, kind: str, key: str, jurisdiction: str | None = None):
    return await conn.fetchrow(
        f"""
        select b.*, j.slug as jurisdiction from area_boundary b
        join jurisdiction j on j.id = b.jurisdiction_id
        where b.kind = $1 and b.key = $2 and ($3::text is null or j.slug = $3)
          and {SHOWN.format("j.id")}
        order by j.slug limit 1
        """,
        kind,
        key_of(kind, key),
        jurisdiction,
    )


def _attribution(boundary_attr: list[str], sources: list[dict]) -> dict:
    meta = _meta(sources)
    parts = [*dict.fromkeys(boundary_attr), meta["attribution"]]
    meta["attribution"] = " / ".join(p for p in parts if p)
    return meta


def _geo(body: dict, cache: str = CACHE) -> Response:
    return Response(
        json.dumps(body, default=str, separators=(",", ":")),
        media_type=GEOJSON,
        headers={"Cache-Control": cache},
    )


@router.get("/areas", response_model=m.AreaRefListEnvelope, tags=["areas"])
async def search(
    conn: Conn,
    response: Response,
    q: Annotated[str, Query(min_length=1, max_length=60, examples=["federal"])],
    jurisdiction: Annotated[str | None, Query(max_length=40, examples=["us-wa-king"])] = None,
    kind: Kind | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> dict:
    """Find a city, neighborhood, census designated place, ZIP code or county by name,
    for search. Each result has a bounding box to zoom to. Fetch its outline from
    `/v1/areas/{kind}/{key}/boundary`."""
    needle = re.sub(r"[%_\\]", "", q).strip().lower()  # no LIKE wildcards from users
    if jurisdiction:
        await _jurisdiction(conn, jurisdiction)
    response.headers["Cache-Control"] = CACHE
    if not needle:
        return {"data": [], "meta": _attribution([], await _sources(conn))}
    # A city or ZIP code across a county line has an outline in both. They're the same one,
    # so it's listed once.
    rows = await conn.fetch(
        f"""
        select b.kind, b.key, b.name, b.district, j.slug as jurisdiction,
          st_xmin(b.geom) as w, st_ymin(b.geom) as s, st_xmax(b.geom) as e,
          st_ymax(b.geom) as n, st_y(st_pointonsurface(b.geom)) as lat,
          st_x(st_pointonsurface(b.geom)) as lng
        from area_boundary b
        join jurisdiction j on j.id = b.jurisdiction_id
        where {SHOWN.format("j.id")}
          and ($2::text is null or j.slug = $2) and ($3::text is null or b.kind = $3)
          and (lower(b.name) like '%' || $1 || '%' or b.key like $1 || '%')
          and ($2::text is not null or not exists (
            select 1 from area_boundary o join jurisdiction oj on oj.id = o.jurisdiction_id
            where o.kind = b.kind and o.source = b.source and o.source_id = b.source_id
              and oj.slug < j.slug and {SHOWN.format("oj.id")}))
        order by
          case when lower(b.name) = $1 or b.key = $1 then 0
               when lower(b.name) like $1 || '%' then 1
               when lower(b.name) like '% ' || $1 || '%' then 2 else 3 end,
          array_position($4::text[], b.kind), b.name, j.slug
        limit $5
        """,
        needle,
        jurisdiction,
        kind,
        list(KINDS),
        limit,
    )
    return {
        "data": [
            {
                "kind": r["kind"],
                "key": r["key"],
                "name": r["name"],
                "district": r["district"],
                "jurisdiction": r["jurisdiction"],
                "bbox": [round(r[c], 6) for c in ("w", "s", "e", "n")],
                "center": {"lat": round(r["lat"], 6), "lng": round(r["lng"], 6)},
            }
            for r in rows
        ],
        "meta": _attribution([], await _sources(conn)),
    }


_FEATURE = """
json_build_object(
  'type', 'Feature',
  'id', b.kind || ':' || b.key,
  'bbox', json_build_array(round(st_xmin(b.geom)::numeric, 6), round(st_ymin(b.geom)::numeric, 6),
                           round(st_xmax(b.geom)::numeric, 6), round(st_ymax(b.geom)::numeric, 6)),
  'geometry', st_asgeojson(case when $7::float8 > 0
                                then st_simplifypreservetopology(b.geom, $7::float8)
                                else b.geom end, 6)::json,
  'properties', json_build_object(
    'kind', b.kind, 'key', b.key, 'name', b.name, 'district', b.district,
    'jurisdiction', j.slug, 'source', b.source, 'source_url', b.source_url,
    'source_id', b.source_id, 'vintage', b.vintage,
    'places', s.places, 'rated', s.rated,
    'avg_metric', case when s.rated >= $6 then round(s.avg_metric::numeric, 2) end,
    'tier_counts', json_build_object('A', s.t_a, 'B', s.t_b, 'C', s.t_c, 'D', s.t_d,
                                     'NEW', s.t_new, 'UNRATED', s.t_unrated)))
"""

_STATS = f"""
left join lateral (
  select count(*) as places,
    count(*) filter (where k.tier = any($5::text[])) as rated,
    avg(k.metric) filter (where k.tier = any($5::text[])) as avg_metric,
    count(*) filter (where k.tier = 'A') as t_a, count(*) filter (where k.tier = 'B') as t_b,
    count(*) filter (where k.tier = 'C') as t_c, count(*) filter (where k.tier = 'D') as t_d,
    count(*) filter (where k.tier = 'NEW') as t_new,
    count(*) filter (where k.tier is null or k.tier = 'UNRATED') as t_unrated
  from establishment e
  left join klybite_rating k
    on k.establishment_id = e.id and k.is_current and k.method_version = $1
  where {OPEN} and {members()}
) s on true
"""

# $1 method, $2 jurisdiction slug, $3 kind, $4 key (or null for all), $5 rated tiers,
# $6 min rated for an average, $7 simplify tolerance in degrees (0 keeps every point)
_BOUNDARIES = f"""
select {_FEATURE} as feature, b.attribution_text
from area_boundary b
join jurisdiction j on j.id = b.jurisdiction_id
{_STATS}
where ($2::text is null or j.slug = $2) and b.kind = $3 and ($4::text is null or b.key = $4)
order by b.name, j.slug
"""


async def _features(conn, jurisdiction, kind, key, detail) -> list[asyncpg.Record]:
    return await conn.fetch(
        _BOUNDARIES,
        METHOD,
        jurisdiction,
        kind,
        key,
        RATED,
        MIN_RATED_FOR_AVG,
        SIMPLIFY[detail],
    )


_GEO_RESPONSE = {200: {"content": {GEOJSON: {}}, "description": "GeoJSON"}}


@router.get(
    "/areas/{kind}/{key}/boundary",
    response_class=Response,
    responses={**_GEO_RESPONSE, 200: {**_GEO_RESPONSE[200], "model": m.BoundaryFeature}},
    tags=["areas"],
)
async def boundary(
    kind: Kind,
    key: Key,
    conn: Conn,
    jurisdiction: Annotated[str | None, Query(max_length=40)] = None,
    detail: Literal["low", "full"] = "full",
) -> Response:
    """One area's outline as a GeoJSON Feature, to highlight it on the map. Properties
    hold the area's place count, tier mix and average red points.

    `detail=low` simplifies the outline to about 20 m, which is plenty for a city."""
    b = await find(conn, kind, key, jurisdiction)
    if b is None:
        raise HTTPException(404, f"No outline for {kind} {key}")
    rows = await _features(conn, b["jurisdiction"], kind, b["key"], detail)
    feature = json.loads(rows[0]["feature"])
    feature["meta"] = _attribution(
        [rows[0]["attribution_text"]], await _sources(conn, b["jurisdiction_id"])
    )
    return _geo(feature)


@router.get(
    "/boundaries",
    response_class=Response,
    responses={200: {**_GEO_RESPONSE[200], "model": m.BoundaryCollection}},
    tags=["map"],
)
async def boundaries(
    jurisdiction: str,
    kind: Kind,
    conn: Conn,
    detail: Literal["low", "full"] = "low",
) -> Response:
    """Every outline of one kind in a jurisdiction as a GeoJSON FeatureCollection, with
    stats on each feature, for shading areas by how they score.

    `avg_metric` is null when an area has fewer than three rated places."""
    j = await _jurisdiction(conn, jurisdiction)
    rows = await _features(conn, jurisdiction, kind, None, detail)
    return _geo(
        {
            "type": "FeatureCollection",
            "features": [json.loads(r["feature"]) for r in rows],
            "meta": _attribution(
                [r["attribution_text"] for r in rows], await _sources(conn, j["id"])
            ),
        },
        # A new county has no outlines until its next run. A kept empty answer would go on
        # hiding the border after it's loaded.
        CACHE if rows else "no-store",
    )


@router.get(
    "/boundaries/in-progress",
    response_class=Response,
    responses={200: {**_GEO_RESPONSE[200], "model": m.InProgressCollection}},
    tags=["map"],
)
async def in_progress(conn: Conn) -> Response:
    """The outline of every county we're working on and don't show yet, as a GeoJSON
    FeatureCollection. Only the outline: its places aren't checked, so nothing here counts
    them. A county leaves this list by itself when it goes live."""
    rows = await conn.fetch(
        f"""
        select b.attribution_text, json_build_object(
          'type', 'Feature',
          'id', b.kind || ':' || b.key,
          'geometry', st_asgeojson(b.geom, 6)::json,
          'properties', json_build_object(
            'kind', b.kind, 'key', b.key, 'name', b.name, 'jurisdiction', j.slug,
            'source', b.source, 'source_url', b.source_url, 'source_id', b.source_id,
            'vintage', b.vintage)) as feature
        from area_boundary b
        join jurisdiction j on j.id = b.jurisdiction_id
        where b.kind = 'county' and not {SHOWN.format("j.id")}
          and exists (select 1 from source s where s.jurisdiction_id = j.id)
        order by b.name, j.slug
        """
    )
    return _geo(
        {
            "type": "FeatureCollection",
            "features": [json.loads(r["feature"]) for r in rows],
            "meta": _attribution([r["attribution_text"] for r in rows], []),
        }
    )


GRID_CELLS = (250, 500, 1000, 2000, 5000)


@router.get(
    "/grid",
    response_class=Response,
    responses={200: {**_GEO_RESPONSE[200], "model": m.GridCollection}},
    tags=["map"],
)
async def grid(
    jurisdiction: str,
    conn: Conn,
    cell: Annotated[int, Query(description=f"Hexagon edge in meters, one of {GRID_CELLS}.")] = 1000,
) -> Response:
    """Places binned into hexagons, as a GeoJSON FeatureCollection, for a heat map over
    the county. Only hexagons with places are sent.

    Each hexagon has its place count, tier mix and average red points. The average is
    null with fewer than three rated places, so one bad place can't paint a block red."""
    if cell not in GRID_CELLS:
        raise HTTPException(422, f"cell must be one of {', '.join(map(str, GRID_CELLS))}")
    j = await _jurisdiction(conn, jurisdiction)
    body = await conn.fetchval(
        f"""
        with pts as (
          select e.id, e.geom::geometry as g, k.tier, k.metric
          from establishment e
          left join klybite_rating k
            on k.establishment_id = e.id and k.is_current and k.method_version = $1
          where e.jurisdiction_id = $2 and {OPEN} and e.geom is not null
        ), utm as (  -- meters, so hexagons are the same size everywhere
          select 32600 + floor((st_x(st_centroid(st_collect(g))) + 180) / 6)::int + 1 as srid
          from pts
        ), p as (
          select id, st_transform(g, utm.srid) as g, tier, metric, utm.srid from pts, utm
        ), binned as (  -- each pin's own hexagon. One on an edge goes in one, not two
          select distinct on (p.id) h.geom, p.srid, p.tier, p.metric
          from p cross join lateral st_hexagongrid($3, p.g) h
          where st_intersects(h.geom, p.g)  -- the call also sends neighbors of the pin
          order by p.id, h.i, h.j
        ), cells as (
          select geom, srid, count(*) as places,
            count(*) filter (where p.tier = any($4::text[])) as rated,
            avg(p.metric) filter (where p.tier = any($4::text[])) as avg_metric,
            count(*) filter (where p.tier = 'A') as t_a,
            count(*) filter (where p.tier = 'B') as t_b,
            count(*) filter (where p.tier = 'C') as t_c,
            count(*) filter (where p.tier = 'D') as t_d,
            count(*) filter (where p.tier = 'NEW') as t_new,
            count(*) filter (where p.tier is null or p.tier = 'UNRATED') as t_unrated
          from binned p
          group by geom, srid
        )
        select json_build_object('type', 'FeatureCollection', 'features',
          coalesce(json_agg(json_build_object(
            'type', 'Feature',
            'geometry', st_asgeojson(st_transform(st_setsrid(geom, srid), 4326), 6)::json,
            'properties', json_build_object(
              'places', places, 'rated', rated,
              'avg_metric', case when rated >= $5 then round(avg_metric::numeric, 2) end,
              'tier_counts', json_build_object('A', t_a, 'B', t_b, 'C', t_c, 'D', t_d,
                                               'NEW', t_new, 'UNRATED', t_unrated)))
            order by st_ymax(geom) desc, st_xmin(geom)), '[]'::json))
        from cells
        """,
        METHOD,
        j["id"],
        float(cell),
        RATED,
        MIN_RATED_FOR_AVG,
    )
    out = json.loads(body)
    out["meta"] = _meta(await _sources(conn, j["id"])) | {"cell_m": cell}
    return _geo(out)
