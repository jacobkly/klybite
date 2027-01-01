"""Area boundaries: the outlines of a jurisdiction's county, cities, census designated
places, ZIP codes and neighborhoods. A health district covers several counties and gets the
outline of each one.

Census TIGERweb (public domain, from the U.S. Census Bureau) gives county, city, CDP
and ZIP code (ZCTA) outlines for the whole country. We use its 1:500,000 cartographic
layers, which are clipped to the shoreline and light enough to draw on a web map.
Cities with their own GIS office add neighborhoods, for example Seattle's Neighborhood
Map Atlas (public domain, PDDL).

Only areas that overlap the county by at least MIN_SHARE of their own area are kept,
so a city across the county line shows up and one that only touches it doesn't. The
kept outline is the whole area, not the part inside the county.

Run on demand with `klybite-ingest boundaries us-wa-king`. Boundaries change once a
year at most. Re-runs on the same input change nothing.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

import asyncpg
import httpx

log = logging.getLogger(__name__)

USER_AGENT = "klybite-ingest (open restaurant inspection data)"
MIN_SHARE = 0.02  # of an area's own size that must fall inside the county
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services"
CENSUS = "census-tiger"
CENSUS_ATTRIBUTION = "U.S. Census Bureau, TIGERweb"


@dataclass(frozen=True)
class Layer:
    kind: str
    url: str  # an ArcGIS REST layer
    where: str
    fields: str
    source: str
    vintage: str
    attribution: str
    parse: Callable[[dict], tuple[str, str, str | None, str]]  # key, name, district, id
    near_county: bool = True  # only ask for features in the county's bounding box


@dataclass(frozen=True)
class Feature:
    kind: str
    key: str
    name: str
    district: str | None
    source_id: str
    geometry: dict
    layer: Layer


def slug(name: str) -> str:
    """'Federal Way' -> 'federal-way', 'Mid-Beacon Hill' -> 'mid-beacon-hill'."""
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _place(p: dict) -> tuple[str, str, str | None, str]:
    return slug(p["BASENAME"]), p["BASENAME"], None, p["GEOID"]


def tiger_layers(state: str, counties: tuple[str, ...]) -> list[Layer]:
    geo = f"{TIGER}/Generalized_ACS2025/Places_CouSub_ConCity_SubMCD/MapServer"
    census = {"source": CENSUS, "attribution": CENSUS_ATTRIBUTION}
    return [
        Layer(
            "county",
            f"{TIGER}/Generalized_ACS2025/State_County/MapServer/11",
            "GEOID in ({})".format(", ".join(f"'{state}{c}'" for c in counties)),
            "GEOID,BASENAME,NAME",
            vintage="ACS2025",
            parse=lambda p: (slug(p["BASENAME"]), p["NAME"], None, p["GEOID"]),
            near_county=False,
            **census,
        ),
        Layer(
            "city", f"{geo}/10", f"STATE = '{state}'", "GEOID,BASENAME", vintage="ACS2025",
            parse=_place, **census,
        ),
        Layer(
            "cdp", f"{geo}/11", f"STATE = '{state}'", "GEOID,BASENAME", vintage="ACS2025",
            parse=_place, **census,
        ),
        Layer(
            "zip",
            f"{TIGER}/Generalized_TAB2020/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/3",
            "1 = 1",
            "GEOID,ZCTA5",
            vintage="TAB2020",
            parse=lambda p: (p["ZCTA5"], p["ZCTA5"], None, p["GEOID"]),
            **census,
        ),
    ]  # fmt: skip


SEATTLE_NEIGHBORHOODS = Layer(
    "neighborhood",
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/nma_nhoods_sub/FeatureServer/0",
    "1 = 1",
    "S_HOOD,L_HOOD",
    source="seattle-gis",
    vintage="Neighborhood Map Atlas",
    attribution="City of Seattle GIS",
    parse=lambda p: (slug(p["S_HOOD"]), p["S_HOOD"], p["L_HOOD"], p["S_HOOD"]),
    near_county=False,
)

# jurisdiction slug -> (state FIPS, FIPS of each county it covers, extra layers)
JURISDICTIONS: dict[str, tuple[str, tuple[str, ...], tuple[Layer, ...]]] = {
    # Ada, Boise, Elmore, Valley
    "us-id-central": ("16", ("001", "015", "039", "085"), ()),
    # Bonneville, Clark, Custer, Fremont, Jefferson, Lemhi, Madison, Teton
    "us-id-eastern": ("16", ("019", "033", "037", "043", "051", "059", "065", "081"), ()),
    # Bannock, Bear Lake, Bingham, Butte, Caribou, Franklin, Oneida, Power
    "us-id-southeastern": ("16", ("005", "007", "011", "023", "029", "041", "071", "077"), ()),
    "us-wa-king": ("53", ("033",), (SEATTLE_NEIGHBORHOODS,)),
    "us-wa-kitsap": ("53", ("035",), ()),
    "us-wa-mason": ("53", ("045",), ()),
    "us-wa-pierce": ("53", ("053",), ()),
    "us-wa-snohomish": ("53", ("061",), ()),
    "us-wa-spokane": ("53", ("063",), ()),
    "us-wa-thurston": ("53", ("067",), ()),
    "us-wa-whitman": ("53", ("075",), ()),
    "us-wa-yakima": ("53", ("077",), ()),
}


def layers_for(jurisdiction: str) -> list[Layer]:
    state, counties, extra = JURISDICTIONS[jurisdiction]
    return [*tiger_layers(state, counties), *extra]


class ArcGis:
    """Reads features from ArcGIS REST layers as GeoJSON in WGS 84."""

    def __init__(self, client: httpx.Client | None = None, retries: int = 2, sleep=time.sleep):
        self.http = client or httpx.Client(timeout=180, headers={"User-Agent": USER_AGENT})
        self.retries, self.sleep = retries, sleep

    def _get(self, url: str, params: dict) -> dict:
        for attempt in range(self.retries + 1):
            try:
                r = self.http.get(url, params=params)
                r.raise_for_status()
                body = r.json()
                if "error" in body:  # ArcGIS reports errors with a 200
                    raise httpx.HTTPError(f"{url}: {body['error']}")
                return body
            except httpx.HTTPError:
                if attempt == self.retries:
                    raise
                self.sleep(5 * 2**attempt)
        raise AssertionError

    def features(self, layer: Layer, bbox: tuple[float, ...] | None = None) -> list[Feature]:
        params = {
            "where": layer.where,
            "outFields": layer.fields,
            "returnGeometry": "true",
            "outSR": "4326",
            "geometryPrecision": "6",
            "orderByFields": layer.fields.split(",")[0],
            "f": "geojson",
        }
        if bbox and layer.near_county:
            params |= {
                "geometry": ",".join(f"{c:.6f}" for c in bbox),
                "geometryType": "esriGeometryEnvelope",
                "inSR": "4326",
                "spatialRel": "esriSpatialRelIntersects",
            }
        out: list[Feature] = []
        while True:
            body = self._get(f"{layer.url}/query", params | {"resultOffset": str(len(out))})
            page = body.get("features") or []
            for f in page:
                if not f.get("geometry"):  # some layers only send outlines at some scales
                    raise ValueError(f"{layer.url} sent a feature with no geometry")
                key, name, district, source_id = layer.parse(f["properties"])
                out.append(
                    Feature(layer.kind, key, name, district, source_id, f["geometry"], layer)
                )
            if not page or not (
                body.get("exceededTransferLimit")
                or body.get("properties", {}).get("exceededTransferLimit")
            ):
                break
        if not out:
            raise ValueError(f"{layer.url} sent no features for {layer.where}")
        return out


def bbox(geometry: dict) -> tuple[float, float, float, float]:
    """(west, south, east, north) of a GeoJSON Polygon or MultiPolygon."""
    rings = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        rings = [rings]
    xs = [pt[0] for poly in rings for ring in poly for pt in ring]
    ys = [pt[1] for poly in rings for ring in poly for pt in ring]
    return min(xs), min(ys), max(xs), max(ys)


def fetch(jurisdiction: str, client: ArcGis | None = None) -> list[Feature]:
    """Every boundary for a jurisdiction, its counties first."""
    client = client or ArcGis()
    county_layer, *rest = layers_for(jurisdiction)
    counties = client.features(county_layer)
    expected = len(JURISDICTIONS[jurisdiction][1])
    if len(counties) != expected:
        raise ValueError(f"expected {expected} county outlines, got {len(counties)}")
    west, south, east, north = zip(*(bbox(c.geometry) for c in counties), strict=True)
    box = min(west), min(south), max(east), max(north)
    out = list(counties)
    for layer in rest:
        found = client.features(layer, box)
        log.info("%s: %d %s outlines", jurisdiction, len(found), layer.kind)
        out += found
    return out


_GEOM = "st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(gj), 4326)), 3))"


async def store(conn: asyncpg.Connection, jurisdiction: str, features: list[Feature]) -> dict:
    """Upsert the boundaries that overlap the county and drop the ones that are gone."""
    jid = await conn.fetchval("select id from jurisdiction where slug = $1", jurisdiction)
    if jid is None:
        raise ValueError(f"no jurisdiction {jurisdiction}")
    seen: dict[tuple[str, str], Feature] = {}
    for f in features:
        if (f.kind, f.key) in seen:
            log.warning("two %s outlines share the key %s, keeping the first", f.kind, f.key)
            continue
        seen[(f.kind, f.key)] = f
    rows = [
        (f.kind, f.key, f.name, f.district, f.layer.source, f.layer.url, f.source_id,
         f.layer.vintage, f.layer.attribution, json.dumps(f.geometry))
        for f in seen.values()
    ]  # fmt: skip

    async with conn.transaction():
        await conn.execute("drop table if exists incoming_boundary")  # an earlier call
        await conn.execute(
            """
            create temp table incoming_boundary (
              kind text, key text, name text, district text, source text, source_url text,
              source_id text, vintage text, attribution_text text, gj text,
              geom geometry, keep boolean
            ) on commit drop
            """
        )
        await conn.executemany(
            "insert into incoming_boundary values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", rows
        )
        await conn.execute(f"update incoming_boundary set geom = {_GEOM}")
        await conn.execute(
            """
            with county as (
              select st_union(geom) as geom from incoming_boundary where kind = 'county')
            update incoming_boundary i set keep = i.kind in ('county', 'neighborhood')
              or (st_intersects(i.geom, c.geom) and st_area(st_intersection(i.geom, c.geom))
                  >= $1 * st_area(i.geom))
            from county c
            """,
            MIN_SHARE,
        )
        status = await conn.execute(
            """
            insert into area_boundary (jurisdiction_id, kind, key, name, district, source,
              source_url, source_id, vintage, attribution_text, geom)
            select $1, kind, key, name, district, source, source_url, source_id, vintage,
              attribution_text, geom
            from incoming_boundary where keep
            on conflict (jurisdiction_id, kind, key) do update set
              name = excluded.name, district = excluded.district, source = excluded.source,
              source_url = excluded.source_url, source_id = excluded.source_id,
              vintage = excluded.vintage, attribution_text = excluded.attribution_text,
              geom = excluded.geom
            where (area_boundary.name, area_boundary.district, area_boundary.source,
                   area_boundary.source_url, area_boundary.source_id, area_boundary.vintage,
                   area_boundary.attribution_text, st_asbinary(area_boundary.geom))
              is distinct from (excluded.name, excluded.district, excluded.source,
                   excluded.source_url, excluded.source_id, excluded.vintage,
                   excluded.attribution_text, st_asbinary(excluded.geom))
            """,
            jid,
        )
        written = int(status.rsplit(" ", 1)[-1])
        status = await conn.execute(
            """
            delete from area_boundary b where b.jurisdiction_id = $1 and not exists (
              select 1 from incoming_boundary i
              where i.keep and i.kind = b.kind and i.key = b.key)
            """,
            jid,
        )
        removed = int(status.rsplit(" ", 1)[-1])
        status = await conn.execute(
            """
            update jurisdiction j set boundary = b.whole
            from (
              select st_multi(st_union(geom order by key))::geography as whole
              from area_boundary where jurisdiction_id = $1 and kind = 'county') b
            where j.id = $1 and j.boundary is distinct from b.whole
            """,
            jid,
        )
        written += int(status.rsplit(" ", 1)[-1])
        kinds = await conn.fetch(
            "select kind, count(*) as n from area_boundary where jurisdiction_id = $1 "
            "group by kind order by kind",
            jid,
        )
    return {
        "areas": {r["kind"]: r["n"] for r in kinds},
        "area_rows_written": written,
        "area_rows_removed": removed,
    }


async def load(conn: asyncpg.Connection, jurisdiction: str, client: ArcGis | None = None) -> dict:
    return await store(conn, jurisdiction, fetch(jurisdiction, client))


async def load_missing(conn: asyncpg.Connection, client: ArcGis | None = None) -> dict:
    """Outlines for every county we have a source for and no border yet. Part of each run,
    so a new county gets its border without anyone remembering to load it."""
    rows = await conn.fetch(
        """
        select j.slug from jurisdiction j
        where exists (select 1 from source s where s.jurisdiction_id = j.id)
          and not exists (
            select 1 from area_boundary b where b.jurisdiction_id = j.id and b.kind = 'county')
        order by j.slug
        """
    )
    done = {}
    for slug in (r["slug"] for r in rows):
        try:
            done[slug] = (await load(conn, slug, client))["areas"]
        except Exception as e:  # one county's outline shouldn't hold back the others
            log.warning("no border for %s: %s", slug, e)
            done[slug] = f"failed: {e}"
    return done
