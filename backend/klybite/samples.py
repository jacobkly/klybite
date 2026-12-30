"""Real API responses saved as files, so the frontend can be built and tested without a
running API.

    klybite-ingest openapi     writes documentation/api/openapi.json
    klybite-ingest samples     writes documentation/api/samples/ from DATABASE_URL

Samples go through the app itself, for a list of URLs picked to cover every response
shape: a place of each tier, one with no map location, a food truck, a chain location,
one with a recent closure, one in a county that publishes no closures or official rating,
plus the lists, map layers, areas and errors. index.json maps
each URL to its file. Picks are made the same way on every run, so a rebuild only
changes what the data changed.

This repo is open, so samples follow the bulk export's coordinate rule. The capture
runs in a transaction that gives every place its open coordinate, or none, and is
always rolled back. Places only King County GIS could place show no location and get
no pin. Then every file is checked for the coordinates that were taken out.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
import httpx

from klybite import export, stores
from klybite.ratings import kly_wa

OUT = Path(__file__).resolve().parents[2] / "documentation" / "api"
JURISDICTION = "us-wa-king"  # where the places come from
NO_OFFICIAL_RATING = "us-wa-snohomish"  # one more place comes from here, if it's loaded
PRETTY_UP_TO = 50_000  # bigger files (pins, boundaries) are written compact
# When a response was made. Set to the capture day, so a rebuild only shows data changes.
FROZEN = ("generated_at", "checked_at")

_COLUMNS = """e.public_id, e.address_line1, e.locality, e.region, e.postal_code,
  e.geocode_source, e.geocode_quality,
  st_y(e.geom::geometry) as lat, st_x(e.geom::geometry) as lng"""
# Two numbers next to each other, as in {"lat":1.0,"lng":2.0}, [id,1.0,2.0] or "1.0,2.0"
_PAIR = re.compile(r"(?<![\d.\-])(?=(-?\d{1,3}\.\d+)[^\d\-]{1,12}(-?\d{1,3}\.\d+))")


def openapi() -> dict:
    from klybite.api.main import app

    return app.openapi()


def write_openapi(path: Path = OUT / "openapi.json") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(openapi(), indent=2, ensure_ascii=False) + "\n"
    path.write_text(text, encoding="utf-8", newline="\n")
    return path


def _key(lat: float, lng: float) -> tuple[float, float]:
    return round(float(lat), 5), round(float(lng), 5)


async def _open_coordinates_only(conn: asyncpg.Connection) -> set[tuple[float, float]]:
    """Give every place its open coordinate, or none. Returns the coordinates taken
    out, rounded to 5 places, so the files can be checked for them."""
    rows = await conn.fetch(f"select {_COLUMNS} from establishment e where e.geom is not null")
    opens = await export.open_locations(conn, rows)
    none = (None, None, None, None)
    changed = [r for r in rows if opens.get(r["public_id"], none)[:2] != (r["lat"], r["lng"])]
    swap = [opens.get(r["public_id"], none) for r in changed]
    await conn.execute(
        """
        update establishment e set
          geom = case when o.lat is null then null
                 else st_setsrid(st_makepoint(o.lng, o.lat), 4326)::geography end,
          geocode_source = o.src, geocode_quality = o.quality
        from unnest($1::text[], $2::float8[], $3::float8[], $4::text[], $5::text[])
          as o(pid, lat, lng, src, quality)
        where e.public_id = o.pid
        """,
        [r["public_id"] for r in changed],
        [s[0] for s in swap],
        [s[1] for s in swap],
        [s[2] for s in swap],
        [s[3] for s in swap],
    )
    kept = {_key(v[0], v[1]) for v in opens.values()}
    return {_key(r["lat"], r["lng"]) for r in changed} - kept


async def _places(conn: asyncpg.Connection, jid) -> dict[str, str]:
    """Places that together show every shape of a place page."""
    most = "(select count(*) from inspection i where i.establishment_id = e.id) desc"
    mapped = "e.geom is not null"
    # Ratings by an older method stay in the table
    current = f"k.is_current and k.method_version = '{kly_wa.VERSION}'"
    wanted = {
        f"tier-{t.lower()}": (
            f"{mapped} and exists (select 1 from klybite_rating k where "
            f"k.establishment_id = e.id and {current} and k.tier = '{t}')",
            most,
        )
        for t in ("A", "B", "C", "D", "NEW")
    }
    wanted |= {
        # A fixed place we couldn't put on the map. Food trucks are never on it.
        "no-location": (
            "e.geom is null and e.establishment_type is distinct from 'food_truck'",
            most,
        ),
        "food-truck": ("e.establishment_type = 'food_truck'", most),
        "chain-location": (
            f"{mapped} and exists (select 1 from chain_member m where m.establishment_id = e.id)",
            most,
        ),
        "store-counter": (
            f"{mapped} and e.native_attributes ? 'program_identifier' and exists (select 1 "
            f"from establishment o where {stores.same('e', 'o')} and o.id <> e.id)",
            most,
        ),
        "recent-closure": (
            mapped,
            "(select max(i.inspection_date) from inspection i where i.establishment_id = e.id "
            "and i.closed_business) desc nulls last",
        ),
    }
    wanted = {name: (f"e.status = 'active' and {w}", order) for name, (w, order) in wanted.items()}
    # The health department dropped it, so it's only on its own page
    wanted["unlisted"] = ("e.status = 'unknown'", most)
    picks: dict[str, str] = {}
    for name, (where, order) in wanted.items():
        pid = await conn.fetchval(
            f"""
            select e.public_id from establishment e
            where e.jurisdiction_id = $1 and e.public_id <> all($2::text[]) and {where}
            order by {order}, e.public_id limit 1
            """,
            jid,
            list(picks.values()),
        )
        if pid is not None:
            picks[name] = pid
    pid = await conn.fetchval(
        f"""
        select e.public_id from establishment e join jurisdiction j on j.id = e.jurisdiction_id
        where j.slug = $1 and e.status = 'active' and {mapped} and exists (
          select 1 from klybite_rating k
          where k.establishment_id = e.id and {current} and k.tier = any('{{A,B,C,D}}'))
        order by {most}, e.public_id limit 1
        """,
        NO_OFFICIAL_RATING,
    )
    if pid is not None:
        picks["no-official-rating"] = pid
    return picks


async def _areas(conn: asyncpg.Connection) -> dict[str, str]:
    """The city, ZIP and neighborhood with the most places."""
    out = {}
    for kind in ("city", "zip", "neighborhood"):
        key = await conn.fetchval(
            """
            select b.key from area_boundary b where b.kind = $1
            order by (select count(*) from establishment e
                      where st_covers(b.geom, e.geom::geometry)) desc, b.key
            limit 1
            """,
            kind,
        )
        if key is not None:
            out[kind] = key
    return out


async def _urls(conn: asyncpg.Connection, j: str) -> list[tuple[str, str, int, str]]:
    """(file name, URL, expected status, what it shows)"""
    jid = await conn.fetchval("select id from jurisdiction where slug = $1", j)
    if jid is None:
        raise SystemExit(f"no jurisdiction {j} in this database")
    q = f"jurisdiction={j}"
    urls = [
        ("jurisdictions", "/v1/jurisdictions", 200, "Every jurisdiction Klybite covers"),
        ("status", "/v1/status", 200, "Freshness of every source"),
        ("pins", "/v1/pins", 200, "Every map pin, as columns and rows"),
        ("feeds", "/v1/feeds", 200, "Recently inspected, recent closures, most improved"),
        ("facets", f"/v1/facets?{q}", 200, "Counts for every filter"),
        ("grid", f"/v1/grid?{q}", 200, "Hex grid for the zoomed out map"),
        ("search", "/v1/search?q=pho", 200, "Name search"),
        (
            "search-near-me",
            "/v1/search?q=coffee&lat=47.6062&lng=-122.3321",
            200,
            "Name search sorted by distance from a point",
        ),
        ("search-no-results", "/v1/search?q=zzqx", 200, "A search with no matches"),
        ("area-search", "/v1/areas?q=sea", 200, "Area name search"),
        ("violation-codes", "/v1/violation-codes", 200, "Violation codes and categories"),
        ("chains", f"/v1/chains?{q}", 200, "Chains, most locations first"),
    ]
    outlines = await conn.fetch(
        """
        select distinct j.slug from area_boundary b join jurisdiction j on j.id = b.jurisdiction_id
        where b.kind = 'county' and j.slug = any($1::text[]) order by j.slug
        """,
        [j, NO_OFFICIAL_RATING],
    )
    for (slug,) in outlines:
        url = f"/v1/boundaries?jurisdiction={slug}&kind=county&detail=full"
        urls.append((f"boundary-{slug}", url, 200, "A county's own outline"))
    chain = await conn.fetchval(
        """
        select c.slug from chain c
        order by (select count(*) from chain_member m where m.chain_id = c.id) desc, c.slug
        limit 1
        """
    )
    if chain:
        urls += [
            ("chain", f"/v1/chains/{chain}", 200, "One chain compared across its locations"),
            ("chain-places", f"/v1/chains/{chain}/places", 200, "Every location of a chain"),
        ]
    for kind, key in (await _areas(conn)).items():
        urls += [
            (f"area-{kind}", f"/v1/areas/{kind}/{key}", 200, f"Stats for one {kind}"),
            (f"area-{kind}-boundary", f"/v1/areas/{kind}/{key}/boundary", 200, "Its outline"),
            (f"boundaries-{kind}", f"/v1/boundaries?{q}&kind={kind}", 200, f"Every {kind}"),
        ]
    for name, pid in (await _places(conn, jid)).items():
        about = name.replace("-", " ")
        urls += [
            (f"place-{name}", f"/v1/places/{pid}", 200, f"Place page: {about}"),
            (f"place-{name}-inspections", f"/v1/places/{pid}/inspections", 200, "Its inspections"),
            (f"place-{name}-nearby", f"/v1/places/{pid}/nearby", 200, "Places nearby"),
            (f"place-{name}-similar", f"/v1/places/{pid}/similar", 200, "Similar places"),
        ]
        if name == "tier-a":
            urls.append(("place-summary", f"/v1/places/{pid}/summary", 200, "A place in a list"))
    urls += [
        ("error-not-found", "/v1/places/notaplace", 404, "Error: no such place"),
        ("error-invalid", "/v1/search", 422, "Error: a missing or bad parameter"),
        ("error-signed-out", "/v1/auth/me", 401, "Error: not signed in"),
    ]
    return urls


async def _fetch(c: httpx.AsyncClient, urls) -> list[dict]:
    out = []
    for name, url, want, about in urls:
        r = await c.get(url)
        if r.status_code != want:
            raise RuntimeError(f"{url} returned {r.status_code}, expected {want}: {r.text[:300]}")
        out.append({"name": name, "url": url, "status": want, "about": about, "body": r.json()})
        if (
            name.endswith("-inspections")
            and r.json().get("next_cursor")
            and not any(x["name"] == "place-inspections-page-2" for x in out)
        ):
            nxt = f"{url}?cursor={r.json()['next_cursor']}"
            page = await c.get(nxt)
            page.raise_for_status()
            out.append(
                {
                    "name": "place-inspections-page-2",
                    "url": nxt,
                    "status": 200,
                    "about": "The next page of inspections, from next_cursor",
                    "body": page.json(),
                }
            )
    return out


def _freeze(body, stamp: str):
    if isinstance(body, dict):
        return {k: stamp if k in FROZEN else _freeze(v, stamp) for k, v in body.items()}
    if isinstance(body, list):
        return [_freeze(v, stamp) for v in body]
    return body


def leaked(text: str, taken: set[tuple[float, float]]) -> list[tuple[float, float]]:
    """Coordinates from `taken` that appear in the text."""
    found = []
    for m in _PAIR.finditer(text):
        key = _key(m.group(1), m.group(2))
        if key in taken:
            found.append(key)
    return found


def _write(out: Path, results: list[dict], taken: set[tuple[float, float]], j: str) -> None:
    files = {}
    for res in results:
        compact = json.dumps(res["body"], ensure_ascii=False, separators=(",", ":"))
        if leaked(compact, taken):
            raise RuntimeError(f"{res['url']} still has King County GIS coordinates")
        files[f"{res['name']}.json"] = (
            compact
            if len(compact) > PRETTY_UP_TO
            else json.dumps(res["body"], ensure_ascii=False, indent=2)
        )
    index = {
        "about": (
            "Real responses from the Klybite API for building the frontend. Each sample "
            "lists the URL it came from. Places that only King County GIS could place "
            "have no location here. See README.md."
        ),
        "jurisdiction": j,
        "samples": [
            {k: res[k] for k in ("name", "url", "status", "about")}
            | {"file": f"{res['name']}.json"}
            for res in results
        ],
    }
    files["index.json"] = json.dumps(index, ensure_ascii=False, indent=2)
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):
        old.unlink()
    for name, text in files.items():
        (out / name).write_text(text + "\n", encoding="utf-8", newline="\n")


async def capture(
    conn: asyncpg.Connection, out: Path = OUT / "samples", jurisdiction: str = JURISDICTION
) -> dict:
    """Fetch every sample through the app on this connection and write the files.
    Changes nothing in the database."""
    from klybite.api import auth, cache
    from klybite.api.db import get_conn
    from klybite.api.main import app

    async def same_conn():
        yield conn

    before = dict(app.dependency_overrides)
    ttl = cache.TTL
    app.dependency_overrides[get_conn] = same_conn
    # One sample is the signed-out error, which a server without accounts doesn't give
    app.dependency_overrides[auth.accounts_on] = lambda: None
    cache.TTL = 0
    tx = conn.transaction()
    await tx.start()
    try:
        taken = await _open_coordinates_only(conn)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://samples") as c:
            results = await _fetch(c, await _urls(conn, jurisdiction))
    finally:
        await tx.rollback()
        cache.TTL = ttl
        app.dependency_overrides.clear()
        app.dependency_overrides.update(before)
    stamp = datetime.now(UTC).strftime("%Y-%m-%dT00:00:00Z")
    for res in results:
        res["body"] = _freeze(res["body"], stamp)
    _write(out, results, taken, jurisdiction)
    return {"samples": len(results), "coordinates_left_out": len(taken), "out": str(out)}
