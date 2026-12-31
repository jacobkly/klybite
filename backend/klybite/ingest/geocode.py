"""Coordinates for places whose source has none.

Free, government providers only (backend plan K8), tried in order:

1. King County address points. The point for this house number on this parcel, so
   the pin sits on the building.
2. US Census batch geocoder. Interpolated along the street.
3. King County parcel centroid. The middle of the parcel, for places on big parcels
   with no matching address point.

Every answer, matched or not, goes in `geocode_cache`, so a re-run only asks about new
or changed places. Coordinates from the source itself or set by hand are never
touched. Food trucks have no fixed location and are never mapped.

Some sources leave out both the city and the ZIP. Census then searches the whole state
and can pick a street of the same name far away, so its answer only counts when it lands
inside the place's own county. When that gives nothing, Census is asked again with each city
in the county, and the answer counts if every match is the same spot.

King County GIS data may be copied and shared but not sold (see
https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights).
`geocode_source` keeps the provider so exports can respect that. Census is also asked
about every place King County placed, so the bulk export has a public domain
coordinate to use instead.
"""

from __future__ import annotations

import csv
import hashlib
import io
import logging
import re
import time
from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from uuid import UUID

import asyncpg
import httpx

log = logging.getLogger(__name__)

USER_AGENT = "klybite-ingest (open restaurant inspection data)"
NOT_MAPPED = ("food_truck",)
NO_MATCH_RETRY_DAYS = 90  # ask again about places nobody could find
KEEP = ("source", "manual")  # geocode_source values this module never overwrites
RESALE_LIMITED = ("kc_address_point", "kc_parcel")  # fine to show, not to resell
SAME_SPOT = 0.002  # degrees, about a block. Matches closer than this are one place
OPEN_PROVIDER = "census"  # public domain, so the bulk export uses it instead


@dataclass(frozen=True)
class Address:
    line1: str
    city: str
    state: str
    zip: str

    @property
    def normalized(self) -> str:
        parts = [self.line1, self.city, self.state, self.zip]
        return ", ".join(re.sub(r"\s+", " ", p or "").strip().upper() for p in parts)

    @property
    def key(self) -> str:
        return _sha(self.normalized)

    @property
    def house_number(self) -> str | None:
        m = re.match(r"\s*(\d+)\b", self.line1 or "")
        return m.group(1) if m else None

    @property
    def vague(self) -> bool:
        """No city and no ZIP, so the street could be anywhere in the state."""
        return not (self.city or "").strip() and not (self.zip or "").strip()


@dataclass(frozen=True)
class Place:
    id: UUID
    address: Address
    parcel: str | None


@dataclass(frozen=True)
class Hit:
    lat: float | None
    lng: float | None
    quality: str


def _sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def _chunks(xs: list, n: int) -> Iterable[list]:
    for i in range(0, len(xs), n):
        yield xs[i : i + n]


class Provider:
    name: str
    batch: int

    def key(self, p: Place) -> tuple[str, str] | None:
        """(cache key, readable label), or None when this provider can't help."""
        raise NotImplementedError

    def lookup(self, items: list[tuple[str, Place]]) -> dict[str, Hit]:
        raise NotImplementedError


class _Http:
    def __init__(self, client, retries: int, sleep: Callable[[float], None], timeout: float):
        self.http = client or httpx.Client(timeout=timeout, headers={"User-Agent": USER_AGENT})
        self.retries = retries
        self.sleep = sleep

    def _send(self, fn: Callable[[], httpx.Response]) -> httpx.Response:
        for attempt in range(self.retries + 1):
            try:
                r = fn()
                r.raise_for_status()
                return r
            except httpx.HTTPError:
                if attempt == self.retries:
                    raise
                self.sleep(5 * 2**attempt)
        raise AssertionError


# --- Census -----------------------------------------------------------------------

CENSUS_URL = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"
CENSUS_BENCHMARK = "Public_AR_Current"


def parse_census(text: str) -> dict[str, Hit]:
    """Census batch CSV: id, input, Match|No_Match|Tie, Exact|Non_Exact, matched, "lng,lat", ..."""
    out: dict[str, Hit] = {}
    for row in csv.reader(io.StringIO(text)):
        if not row:
            continue
        rid, status = row[0], row[2] if len(row) > 2 else ""
        if status == "Match" and len(row) > 5 and "," in row[5]:
            lng, lat = (float(x) for x in row[5].split(","))
            out[rid] = Hit(lat, lng, row[3].lower())
        else:
            out[rid] = Hit(None, None, "tie" if status == "Tie" else "no_match")
    return out


class Census(_Http, Provider):
    name = "census"
    batch = 1000  # Census allows 10,000. Smaller batches fail less and retry cheaply.

    def __init__(self, client=None, retries: int = 2, sleep=time.sleep):
        super().__init__(client, retries, sleep, timeout=600)

    def key(self, p: Place) -> tuple[str, str] | None:
        return (p.address.key, p.address.normalized) if p.address.line1 else None

    def lookup(self, items: list[tuple[str, Place]]) -> dict[str, Hit]:
        buf = io.StringIO()
        w = csv.writer(buf)
        for k, p in items:
            a = p.address
            w.writerow([k, a.line1, a.city, a.state, a.zip])
        r = self._send(
            lambda: self.http.post(
                CENSUS_URL,
                data={"benchmark": CENSUS_BENCHMARK},
                files={"addressFile": ("addresses.csv", buf.getvalue(), "text/csv")},
            )
        )
        return parse_census(r.text)


# --- King County GIS ----------------------------------------------------------------

KC_GIS = "https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services"
KC_ADDRESS_POINTS = f"{KC_GIS}/ADDRESS_POINT_642/FeatureServer/0/query"
KC_PARCELS = f"{KC_GIS}/PARCEL_AREA_439/FeatureServer/0/query"
_PIN = re.compile(r"^\d{10}$")


class _KingCounty(_Http, Provider):
    batch = 100  # parcels per request

    def __init__(self, client=None, retries: int = 2, sleep=time.sleep, delay: float = 1.0):
        super().__init__(client, retries, sleep, timeout=60)
        self.delay = delay

    def _query(self, url: str, params: dict) -> list[dict]:
        """All features for a query, following the 1,000 row pages."""
        out: list[dict] = []
        offset = 0
        while True:
            q = params | {"f": "json", "resultOffset": offset, "orderByFields": "OBJECTID"}
            data = self._send(lambda q=q: self.http.get(url, params=q)).json()
            if "error" in data:
                raise httpx.HTTPError(f"King County GIS error: {data['error']}")
            feats = data.get("features", [])
            out += feats
            self.sleep(self.delay)
            if not data.get("exceededTransferLimit") or not feats:
                return out
            offset += len(feats)

    @staticmethod
    def _pins(items: list[tuple[str, Place]]) -> str:
        pins = sorted({p.parcel for _, p in items if p.parcel and _PIN.match(p.parcel)})
        return "PIN IN (" + ",".join(f"'{x}'" for x in pins) + ")"


class KingAddressPoints(_KingCounty):
    name = "kc_address_point"

    def key(self, p: Place) -> tuple[str, str] | None:
        hn = p.address.house_number
        if not (p.parcel and _PIN.match(p.parcel) and hn):
            return None
        return _sha(f"{self.name}|{p.parcel}|{hn}"), f"PIN {p.parcel} #{hn}"

    def lookup(self, items: list[tuple[str, Place]]) -> dict[str, Hit]:
        feats = self._query(
            KC_ADDRESS_POINTS,
            {
                "where": self._pins(items),
                "outFields": "PIN,ADDR_HN,PRIM_ADDR,LAT,LON",
                "returnGeometry": "false",
            },
        )
        best: dict[tuple[str, str], dict] = {}
        for f in feats:
            a = f["attributes"]
            if a.get("LAT") is None or a.get("LON") is None:
                continue
            k = (a["PIN"], str(a.get("ADDR_HN") or "").strip())
            if k not in best or (a.get("PRIM_ADDR") or 0) > (best[k].get("PRIM_ADDR") or 0):
                best[k] = a
        out = {}
        for k, p in items:
            a = best.get((p.parcel, p.address.house_number))
            out[k] = Hit(a["LAT"], a["LON"], "address_point") if a else Hit(None, None, "no_match")
        return out


class KingParcels(_KingCounty):
    name = "kc_parcel"

    def key(self, p: Place) -> tuple[str, str] | None:
        if not (p.parcel and _PIN.match(p.parcel)):
            return None
        return _sha(f"{self.name}|{p.parcel}"), f"PIN {p.parcel}"

    def lookup(self, items: list[tuple[str, Place]]) -> dict[str, Hit]:
        feats = self._query(
            KC_PARCELS,
            {
                "where": self._pins(items),
                "outFields": "PIN",
                "returnGeometry": "false",
                "returnCentroid": "true",
                "outSR": "4326",
            },
        )
        cent = {f["attributes"]["PIN"]: f.get("centroid") for f in feats}
        out = {}
        for k, p in items:
            c = cent.get(p.parcel)
            out[k] = Hit(c["y"], c["x"], "parcel_centroid") if c else Hit(None, None, "no_match")
        return out


def default_chain() -> list[Provider]:
    return [KingAddressPoints(), Census(), KingParcels()]


# --- the run ------------------------------------------------------------------------


async def _cached(conn: asyncpg.Connection, keys: Iterable[str]) -> dict[str, Hit]:
    rows = await conn.fetch(
        """
        select address_hash, st_y(geom::geometry) as lat, st_x(geom::geometry) as lng,
          match_quality
        from geocode_cache
        where address_hash = any($1::text[])
          and (geom is not null or geocoded_at > now() - make_interval(days => $2))
        """,
        list(keys),
        NO_MATCH_RETRY_DAYS,
    )
    return {r["address_hash"]: Hit(r["lat"], r["lng"], r["match_quality"]) for r in rows}


async def _store(conn: asyncpg.Connection, provider: str, rows: list[tuple[str, str, Hit]]):
    await conn.execute(
        """
        insert into geocode_cache
          (address_hash, normalized_address, geom, provider, match_quality, geocoded_at)
        select k, n,
          case when la is null then null
            else st_setsrid(st_makepoint(lo, la), 4326)::geography end,
          $6, q, now()
        from unnest($1::text[], $2::text[], $3::float8[], $4::float8[], $5::text[])
          as t(k, n, la, lo, q)
        on conflict (address_hash) do update set
          normalized_address = excluded.normalized_address, geom = excluded.geom,
          provider = excluded.provider, match_quality = excluded.match_quality,
          geocoded_at = excluded.geocoded_at
        """,
        [k for k, _, _ in rows],
        [n for _, n, _ in rows],
        [h.lat for _, _, h in rows],
        [h.lng for _, _, h in rows],
        [h.quality for _, _, h in rows],
        provider,
    )


async def _ask(
    conn: asyncpg.Connection, prov: Provider, places: list[Place]
) -> tuple[dict[UUID, Hit], int]:
    """The provider's coordinates for each place it can find, from the cache where
    possible. Also returns how many addresses had to be looked up."""
    want = {p.id: (p, k) for p in places if (k := prov.key(p))}
    hits = await _cached(conn, {k[0] for _, k in want.values()})
    todo: dict[str, tuple[str, Place]] = {}
    for p, (key, label) in want.values():
        if key not in hits:
            todo.setdefault(key, (label, p))
    for chunk in _chunks(list(todo.items()), prov.batch):
        got = prov.lookup([(k, p) for k, (_, p) in chunk])
        new = [(k, label, got.get(k, Hit(None, None, "no_match"))) for k, (label, _) in chunk]
        await _store(conn, prov.name, new)
        hits.update({k: h for k, _, h in new})
        log.info("%s: %d looked up", prov.name, len(chunk))
    found = {}
    for pid, (_, (key, _)) in want.items():
        h = hits.get(key)
        if h and h.lat is not None:
            found[pid] = h
    return found, len(todo)


async def _in_own_county(conn: asyncpg.Connection, found: dict[UUID, Hit]) -> set[UUID]:
    """The places whose coordinates fall inside their own county. A county with no border
    loaded has none, since there's nothing to check against."""
    rows = await conn.fetch(
        """
        select t.id
        from unnest($1::uuid[], $2::float8[], $3::float8[]) as t(id, la, lo)
        join establishment e on e.id = t.id
        where exists (
          select 1 from area_boundary b
          where b.jurisdiction_id = e.jurisdiction_id and b.kind = 'county'
            and st_covers(b.geom, st_setsrid(st_makepoint(t.lo, t.la), 4326)))
        """,
        list(found),
        [h.lat for h in found.values()],
        [h.lng for h in found.values()],
    )
    return {r["id"] for r in rows}


async def _by_city(
    conn: asyncpg.Connection, prov: Provider, places: list[Place]
) -> tuple[dict[UUID, Hit], int]:
    """For places with no city or ZIP: ask with each city in their county. A place counts as
    found when all the matches in the county are the same spot. Two spots mean two towns have
    that address, and we can't tell which one it is."""
    rows = await conn.fetch(
        """
        select e.id, b.name from establishment e
        join area_boundary b on b.jurisdiction_id = e.jurisdiction_id and b.kind in ('city', 'cdp')
        where e.id = any($1::uuid[])
        order by b.name, e.id
        """,
        [p.id for p in places],
    )
    by_id = {p.id: p for p in places}
    in_city: dict[str, list[Place]] = defaultdict(list)
    for r in rows:
        p = by_id[r["id"]]
        in_city[r["name"]].append(replace(p, address=replace(p.address, city=r["name"])))

    asked = 0
    hits: dict[UUID, list[Hit]] = defaultdict(list)
    for there in in_city.values():
        found, n = await _ask(conn, prov, there)
        asked += n
        for pid in await _in_own_county(conn, found):
            hits[pid].append(found[pid])

    def one_spot(hs: list[Hit]) -> bool:
        lats, lngs = [h.lat for h in hs], [h.lng for h in hs]
        return max(lats) - min(lats) < SAME_SPOT and max(lngs) - min(lngs) < SAME_SPOT

    # An exact match first, so the pin doesn't depend on the order of the cities
    best = {
        pid: min(hs, key=lambda h: (h.quality != "exact", h.lat, h.lng))
        for pid, hs in hits.items()
        if one_spot(hs)
    }
    return best, asked


async def geocode(
    conn: asyncpg.Connection,
    jurisdiction_id: UUID | None = None,
    providers: list[Provider] | None = None,
) -> dict:
    """Fill in coordinates for every fixed-location place that needs them. Idempotent."""
    providers = default_chain() if providers is None else providers
    rows = await conn.fetch(
        """
        select id, address_line1, locality, region, postal_code,
          native_attributes->>'parcel_number' as parcel, geocode_source, geocode_quality,
          st_y(geom::geometry) as lat, st_x(geom::geometry) as lng
        from establishment
        where ($1::uuid is null or jurisdiction_id = $1)
          and coalesce(geocode_source, '') <> all($2::text[])
          and coalesce(establishment_type, '') <> all($3::text[])
        """,
        jurisdiction_id,
        list(KEEP),
        list(NOT_MAPPED),
    )
    places = [
        Place(
            r["id"],
            Address(r["address_line1"], r["locality"], r["region"], r["postal_code"]),
            r["parcel"],
        )
        for r in rows
    ]

    vague = {p.id for p in places if p.address.vague}
    resolved: dict[UUID, tuple[str, Hit]] = {}
    asked: dict[str, int] = {}
    for prov in providers:
        found, asked[prov.name] = await _ask(
            conn, prov, [p for p in places if p.id not in resolved]
        )
        # Census only has the address text to go on. The others look up a parcel number.
        if prov.name == Census.name and vague:
            check = {i: h for i, h in found.items() if i in vague}
            wrong = check.keys() - await _in_own_county(conn, check)
            found = {i: h for i, h in found.items() if i not in wrong}
            if wrong:
                log.info("%s: %d without a city or ZIP not trusted", prov.name, len(wrong))
            left = [p for p in places if p.id in vague - found.keys() - resolved.keys()]
            more, asked[f"{prov.name}_by_city"] = await _by_city(conn, prov, left)
            found |= more
        resolved.update({pid: (prov.name, h) for pid, h in found.items()})

    # The bulk export can't carry King County GIS coordinates, so also ask the open
    # provider about places King County placed. Cached like every other answer.
    open_prov = next((p for p in providers if p.name == OPEN_PROVIDER), None)
    if open_prov:
        limited = [p for p in places if resolved.get(p.id, ("",))[0] in RESALE_LIMITED]
        _, asked[f"{OPEN_PROVIDER}_for_export"] = await _ask(conn, open_prov, limited)

    # Write where the answer differs from what the place has now.
    upd: list[tuple] = []
    for r in rows:
        src, h = resolved.get(r["id"], (None, None))
        new = (h.lat, h.lng, src, h.quality) if h else (None, None, None, None)
        old = (r["lat"], r["lng"], r["geocode_source"], r["geocode_quality"])
        if new != old:
            upd.append((r["id"], *new))
    if upd:
        await conn.execute(
            """
            update establishment e set
              geom = case when t.la is null then null
                else st_setsrid(st_makepoint(t.lo, t.la), 4326)::geography end,
              geocode_source = t.s, geocode_quality = t.q
            from unnest($1::uuid[], $2::float8[], $3::float8[], $4::text[], $5::text[])
              as t(id, la, lo, s, q)
            where e.id = t.id
            """,
            *(list(c) for c in zip(*upd, strict=True)),
        )

    stats = await conn.fetchrow(
        """
        select
          count(*) filter (where coalesce(establishment_type, '') <> all($2::text[])) as fixed,
          count(*) filter (where geom is not null
            and coalesce(establishment_type, '') <> all($2::text[])) as mapped,
          count(*) filter (where coalesce(establishment_type, '') = any($2::text[]))
            as not_mapped
        from establishment where ($1::uuid is null or jurisdiction_id = $1)
        """,
        jurisdiction_id,
        list(NOT_MAPPED),
    )
    by_source = await conn.fetch(
        "select geocode_source, count(*) from establishment "
        "where geom is not null and ($1::uuid is null or jurisdiction_id = $1) group by 1",
        jurisdiction_id,
    )
    return {
        "asked": asked,
        "updated": len(upd),
        "fixed_location": stats["fixed"],
        "mapped": stats["mapped"],
        "missing": stats["fixed"] - stats["mapped"],
        "not_mapped_mobile": stats["not_mapped"],
        "by_provider": {r["geocode_source"]: r["count"] for r in by_source},
    }
