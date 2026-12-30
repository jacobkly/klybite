"""Bulk export: one zip per jurisdiction for anyone who wants the data.

LIVES-style files (businesses.csv, inspections.csv, violations.csv, feed_info.csv)
plus a README. Official results are copied exactly as published, so `score` keeps
the source's own scale. Klybite's tier and percentile sit in their own columns.

Coordinates are only ones anyone may reuse: the source's own and hand-set ones as
they are, and the U.S. Census geocoder (public domain) for everything else. King
County GIS coordinates are left out. Its terms allow sharing but not resale, and the
export is CC BY 4.0, which allows resale. A place without an open coordinate gets
blank latitude and longitude.
"""

from __future__ import annotations

import csv
import io
import json
import os
import zipfile
from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import asyncpg

from klybite.ingest.geocode import OPEN_PROVIDER, RESALE_LIMITED, Address
from klybite.ratings import kly_wa

OPEN_AS_IS = ("source", "manual", OPEN_PROVIDER)  # geocode_source values exported as they are
LIVES_TYPE = {
    "routine": "routine",
    "follow_up": "followup",
    "complaint": "complaint",
    "pre_opening": "initial",
}

BUSINESSES = [
    "business_id",
    "name",
    "display_name",
    "address",
    "city",
    "state",
    "postal_code",
    "latitude",
    "longitude",
    "location_source",
    "location_quality",
    "phone_number",
    "type",
    "native_type",
    "risk_level",
    "status",
    "native_rating",
    "native_rating_as_of",
    "klybite_tier",
    "klybite_metric",
    "klybite_percentile",
    "klybite_as_of",
    "source_business_ids",
]
INSPECTIONS = [
    "business_id",
    "inspection_id",
    "date",
    "type",
    "native_type",
    "score",
    "red_points",
    "blue_points",
    "result",
    "closed_business",
    "source",
]
VIOLATIONS = [
    "business_id",
    "inspection_id",
    "date",
    "code",
    "severity",
    "points",
    "description",
]


def export_dir() -> Path:
    return Path(os.environ.get("KLYBITE_EXPORT_DIR", "data/export"))


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, date):
        return v.strftime("%Y%m%d")  # LIVES dates
    if isinstance(v, Decimal):
        return format(v.normalize(), "f")
    if isinstance(v, float):
        return f"{v:.6f}"
    return str(v)


def _row(values: Iterable) -> list[str]:
    return [_cell(v) for v in values]


class _Zip:
    """Writes files into a zip with a fixed timestamp, so the same data gives the
    same bytes."""

    def __init__(self, path: Path, day: date):
        self.zf = zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED)
        self.stamp = (day.year, day.month, day.day, 0, 0, 0)

    def open(self, name: str) -> io.TextIOWrapper:
        info = zipfile.ZipInfo(name, date_time=self.stamp)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        return io.TextIOWrapper(self.zf.open(info, "w"), encoding="utf-8", newline="")

    def close(self) -> None:
        self.zf.close()


async def open_locations(
    conn: asyncpg.Connection, rows: list[asyncpg.Record]
) -> dict[str, tuple[float, float, str, str | None]]:
    """The coordinate each place may carry in open data: lat, lng, source and quality,
    by public ID.

    Source, manual and Census coordinates are used as they are. King County GIS ones can
    be shared but not resold, so they're swapped for the Census match of the same address
    when there is one. A place missing from the result has no open coordinate.

    Rows need public_id, address_line1, locality, region, postal_code, geocode_source,
    geocode_quality, lat and lng.
    """

    def addr(r) -> Address:
        return Address(r["address_line1"], r["locality"], r["region"], r["postal_code"])

    limited = {addr(r).key for r in rows if r["geocode_source"] in RESALE_LIMITED}
    open_hits = {
        h["address_hash"]: h
        for h in await conn.fetch(
            """
            select address_hash, st_y(geom::geometry) as lat, st_x(geom::geometry) as lng,
              match_quality
            from geocode_cache
            where provider = $2 and geom is not null and address_hash = any($1::text[])
            """,
            list(limited),
            OPEN_PROVIDER,
        )
    }
    out = {}
    for r in rows:
        src = r["geocode_source"]
        if src in OPEN_AS_IS and r["lat"] is not None:
            out[r["public_id"]] = (r["lat"], r["lng"], src, r["geocode_quality"])
        elif src in RESALE_LIMITED and (h := open_hits.get(addr(r).key)):
            out[r["public_id"]] = (h["lat"], h["lng"], OPEN_PROVIDER, h["match_quality"])
    return out


async def _places(conn: asyncpg.Connection, jid) -> tuple[list[list[str]], dict]:
    rows = await conn.fetch(
        """
        select e.public_id, e.name, e.display_name,
          concat_ws(' ', e.address_line1, e.address_line2) as address,
          e.address_line1, e.locality, e.region, e.postal_code, e.phone,
          e.establishment_type, e.native_type, e.risk_level, e.status,
          e.geocode_source, e.geocode_quality,
          st_y(e.geom::geometry) as lat, st_x(e.geom::geometry) as lng,
          n.value as native_rating, n.as_of as native_as_of,
          k.tier, k.metric, k.percentile, k.as_of as k_as_of,
          (select string_agg(l.source_business_id, ' ' order by l.source_business_id)
             from establishment_source_link l where l.establishment_id = e.id) as source_ids
        from establishment e
        left join lateral (
          select value, as_of from native_rating
          where establishment_id = e.id and origin = 'published'
          order by as_of desc limit 1
        ) n on n.value <> ''
        left join klybite_rating k
          on k.establishment_id = e.id and k.method_version = $2 and k.is_current
        where e.jurisdiction_id = $1
        order by e.public_id
        """,
        jid,
        kly_wa.VERSION,
    )

    opens = await open_locations(conn, rows)
    out = []
    stats = {"places": len(rows), "with_coordinates": 0, "coordinates_left_out": 0}
    for r in rows:
        lat, lng, loc_src, quality = opens.get(r["public_id"], (None, None, None, None))
        if lat is not None:
            stats["with_coordinates"] += 1
        elif r["lat"] is not None:
            stats["coordinates_left_out"] += 1
        out.append(
            _row(
                [
                    r["public_id"],
                    r["name"],
                    r["display_name"],
                    r["address"],
                    r["locality"],
                    r["region"],
                    r["postal_code"],
                    lat,
                    lng,
                    loc_src,
                    quality,
                    r["phone"],
                    r["establishment_type"],
                    r["native_type"],
                    r["risk_level"],
                    r["status"],
                    r["native_rating"],
                    r["native_as_of"],
                    r["tier"],
                    r["metric"],
                    r["percentile"],
                    r["k_as_of"],
                    r["source_ids"],
                ]
            )
        )
    return out, stats


async def _stream(conn: asyncpg.Connection, f: io.TextIOWrapper, header, query, *args) -> int:
    w = csv.writer(f)
    w.writerow(header)
    n = 0
    async for r in conn.cursor(query, *args, prefetch=5000):
        w.writerow(_row(r.values()))
        n += 1
    return n


def _readme(j, sources, day: date, stats: dict) -> str:
    credits = "\n".join(
        f"- {s['attribution_text']} License: {s['license'] or 'see the source'}. "
        f"Terms: {s['terms_url'] or s['base_url']}"
        for s in sources
    )
    return f"""# Klybite export: {j["name"]}

Built {day.isoformat()}. {stats["places"]} places, {stats["inspections"]} inspections,
{stats["violations"]} violations.

Food safety inspection results from the health department, collected and cleaned up
by Klybite. Always check the official record before you rely on a result.

## Sources

{credits}

Inspection results, scores and ratings are copied exactly as the health department
published them. Klybite never changes them.

## License

The data from the sources keeps its own license (above). Klybite's own work in this
file is CC BY 4.0. That covers the cleaned up names, the place grouping, the
coordinates and the Klybite tier and percentile. Please credit "Klybite" and the
health department.

## Files

- `businesses.csv` has one row per place. `business_id` is Klybite's public ID. It
  never changes, so it's safe to store.
- `inspections.csv` has one row per inspection. `score` uses the health
  department's own scale. In King County that's red points, and lower is better.
- `violations.csv` has one row per violation. `description` is the official text.
- `feed_info.csv` describes this file.

Dates are YYYYMMDD, like the LIVES format.

## Coordinates

Coordinates come from the source itself or the U.S. Census Bureau geocoder, which is
public domain. The Klybite map uses King County GIS address points for some places
because they sit right on the building. Those can be shared but not sold, so they
aren't in this file. Where Census couldn't place an address, latitude and longitude
are blank. {stats["with_coordinates"]} places have coordinates here.
`location_source` says where each one came from.

## Klybite tier

`klybite_tier` runs from A (best) to D. NEW means not enough inspections yet.
UNRATED means the place failed a recent inspection and we don't have its points. The
formula is open and documented in the Klybite methodology. Method version
{kly_wa.VERSION}.
"""


async def build(
    conn: asyncpg.Connection, slug: str, out_dir: Path | None = None, today: date | None = None
) -> dict:
    """Write {out_dir}/{slug}.zip. Replaces the old file only once the new one is done."""
    j = await conn.fetchrow(
        "select id, slug, name, timezone from jurisdiction where slug = $1", slug
    )
    if j is None:
        raise ValueError(f"no jurisdiction {slug}")
    out_dir = out_dir or export_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    day = today or datetime.now(ZoneInfo(j["timezone"])).date()  # local to the place
    sources = await conn.fetch(
        "select slug, attribution_text, license, terms_url, base_url from source "
        "where jurisdiction_id = $1 and active order by slug",
        j["id"],
    )
    final = out_dir / f"{slug}.zip"
    tmp = out_dir / f".{slug}.zip.tmp"
    z = _Zip(tmp, day)
    try:
        async with conn.transaction():  # cursors need one
            places, stats = await _places(conn, j["id"])
            with z.open("businesses.csv") as f:
                w = csv.writer(f)
                w.writerow(BUSINESSES)
                w.writerows(places)
            with z.open("inspections.csv") as f:
                stats["inspections"] = await _stream(
                    conn,
                    f,
                    INSPECTIONS,
                    """
                    select e.public_id, i.source_inspection_id, i.inspection_date,
                      coalesce(($2::jsonb ->> i.inspection_type), i.inspection_type),
                      i.native_inspection_type, i.score, i.red_points, i.blue_points,
                      i.native_result, i.closed_business, s.slug
                    from inspection i
                    join establishment e on e.id = i.establishment_id
                    join source s on s.id = i.source_id
                    where e.jurisdiction_id = $1
                    order by e.public_id, i.inspection_date, i.source_inspection_id
                    """,
                    j["id"],
                    json.dumps(LIVES_TYPE),
                )
            with z.open("violations.csv") as f:
                stats["violations"] = await _stream(
                    conn,
                    f,
                    VIOLATIONS,
                    """
                    select e.public_id, i.source_inspection_id, i.inspection_date,
                      v.native_code, v.severity, v.points, v.original_text
                    from violation v
                    join inspection i on i.id = v.inspection_id
                    join establishment e on e.id = i.establishment_id
                    where e.jurisdiction_id = $1
                    order by e.public_id, i.inspection_date, i.source_inspection_id,
                      v.source_violation_id
                    """,
                    j["id"],
                )
        with z.open("feed_info.csv") as f:
            w = csv.writer(f)
            w.writerow(["feed_date", "feed_version", "municipality_name", "municipality_url"])
            url = sources[0]["terms_url"] if sources else None
            w.writerow(_row([day, kly_wa.VERSION, j["name"], url]))
        with z.open("README.md") as f:
            f.write(_readme(j, sources, day, stats))
    except BaseException:
        z.close()
        tmp.unlink(missing_ok=True)
        raise
    z.close()
    os.replace(tmp, final)
    return {"jurisdiction": slug, "file": str(final), "bytes": final.stat().st_size, **stats}


async def build_all(conn: asyncpg.Connection, out_dir: Path | None = None) -> list[dict]:
    """An export for every jurisdiction with at least one successful ingest, where every
    source lets people reuse its data for anything. The export is CC BY 4.0, so a source
    that hasn't said so yet stays out of it."""
    slugs = await conn.fetch(
        """
        select j.slug from jurisdiction j join source s on s.jurisdiction_id = j.id
        where s.active
        group by j.slug
        having bool_and(s.commercial_ok) and bool_or(s.last_success_at is not null)
        order by j.slug
        """
    )
    return [await build(conn, r["slug"], out_dir) for r in slugs]
