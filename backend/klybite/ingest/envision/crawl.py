"""Get every place out of a portal that only shows 50 search results at a time.

Listing: search by ZIP code prefix, one digit longer whenever a search comes back full.
A full 5-digit ZIP code splits by name the same way. Then a pass over first letters
with no ZIP code checks the result and picks up places with no ZIP code.

The list is saved too, so a pull that fails after it doesn't search all over again.

History: one request for a place's permits and one per permit. Each place is cached on
disk as soon as it's fetched, so a first load that takes hours can stop and pick up
where it left off. After that only places with a new inspection are fetched, plus a
slice of the oldest ones to catch corrections and new permits.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

from klybite.ingest.envision.client import CAP, EnvisionClient

log = logging.getLogger(__name__)

DIGITS = "0123456789"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
# The search treats % as a wildcard, and _ and [ may be too, so they're never sent.
MARKS = "&'-.#/,(@!*+$\""
REFRESH_SHARE = 12  # each pull refetches 1 in this many places, so all of them in a quarter
REFRESH_AFTER = timedelta(days=28)
LISTING_LASTS = timedelta(days=7)


@dataclass
class Listing:
    places: dict[str, dict] = field(default_factory=dict)  # FacilityId -> search row
    searches: int = 0
    # Places a full search showed that the narrower searches didn't. Should stay empty.
    gaps: set[str] = field(default_factory=set)


def list_places(client: EnvisionClient) -> Listing:
    out = Listing()

    def search(**q: str) -> list[dict]:
        out.searches += 1
        if out.searches % 100 == 0:
            log.info("%d searches, %d places so far", out.searches, len(out.places))
        return client.search(**q)

    def keep(rows: list[dict], check: bool) -> None:
        for r in rows:
            if check and r["FacilityId"] not in out.places:
                out.gaps.add(r["FacilityId"])
            out.places[r["FacilityId"]] = r

    def by_name(zip_code: str, name: str) -> None:
        rows = search(zip_code=zip_code, name=name)
        full = len(rows) >= CAP
        if full:
            for c in LETTERS + DIGITS + " " + MARKS:
                by_name(zip_code, name + c)
        keep(rows, check=full)

    def by_zip(zip_code: str) -> None:
        rows = search(zip_code=zip_code)
        full = len(rows) >= CAP
        if full and len(zip_code) < 5:
            for d in DIGITS:
                by_zip(zip_code + d)
        elif full:
            for c in LETTERS + DIGITS:
                by_name(zip_code, c)
        keep(rows, check=full)

    for d in DIGITS:
        by_zip(d)
    for c in LETTERS + DIGITS + MARKS:
        keep(search(name=c), check=True)
    return out


def saved_listing(client: EnvisionClient, path: Path, today: date, *, fresh: bool) -> Listing:
    """The list from an earlier try this week, or a new one."""
    saved = None if fresh else _read(path)
    if saved and today < date.fromisoformat(saved["listed"]) + LISTING_LASTS:
        return Listing(places=saved["places"], gaps=set(saved["gaps"]))
    out = list_places(client)
    _write(path, {"listed": today.isoformat(), "places": out.places, "gaps": sorted(out.gaps)})
    return out


def _version(facility: dict) -> tuple:
    """Changes when a place gets a new inspection."""
    return facility.get("LastScore"), facility.get("attachmentId")


def _fetch(client: EnvisionClient, facility: dict, today: date) -> dict:
    programs = client.programs(facility["FacilityId"])
    return {
        "fetched": today.isoformat(),
        "facility": facility,
        "programs": programs,
        "inspections": {p["ProgramId"]: client.inspections(p["ProgramId"]) for p in programs},
    }


def _write(path: Path, record: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False))
        # Without this, losing power can leave a renamed file full of zeros.
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


def _read(path: Path) -> dict | None:
    """What's saved there, or None if nothing is or the file is broken."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except ValueError:
        log.warning("%s is broken, fetching it again", path.name)
        return None


def fetch_places(
    client: EnvisionClient, facilities: Iterable[dict], cache: Path, today: date
) -> tuple[list[dict], int]:
    """Every listed place with its permits and inspections, and how many were fetched."""
    facilities = sorted(facilities, key=lambda f: f["FacilityId"])
    have: dict[str, dict] = {}
    for f in facilities:
        record = _read(cache / f"{f['FacilityId']}.json")
        if record and _version(record["facility"]) == _version(f):
            have[f["FacilityId"]] = record

    old = sorted(
        (r["fetched"], fid)
        for fid, r in have.items()
        if date.fromisoformat(r["fetched"]) <= today - REFRESH_AFTER
    )
    for _, fid in old[: -(-len(facilities) // REFRESH_SHARE)]:
        del have[fid]

    out, fetched, todo = [], 0, len(facilities) - len(have)
    for f in facilities:
        record = have.get(f["FacilityId"])
        if record is None:
            record = _fetch(client, f, today)
            _write(cache / f"{f['FacilityId']}.json", record)
            fetched += 1
            if fetched % 100 == 0:
                log.info("%d of %d places fetched", fetched, todo)
        # The name and address can change without a new inspection, so the listing wins.
        out.append(record | {"facility": f})
    return out, fetched
