"""Get the list of places in one request, then the history page of each one.

Each place is saved as soon as it's fetched, so a pull that stops partway picks up where it
left off. After the first pull only places whose score or rating changed are fetched, plus a
quarter of the rest. A new inspection with the same score doesn't show in the list, and this
is how we catch it within about a month.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from pathlib import Path

from klybite.ingest.envision.crawl import _read, _write
from klybite.ingest.kitsap import HISTORY_URL, LISTING_URL
from klybite.ingest.kitsap.page import PageChanged, Unavailable, rows
from klybite.ingest.polite import PoliteClient

log = logging.getLogger(__name__)

DELAY = 2.0  # seconds between requests
REFRESH_SHARE = 4  # each pull refetches 1 in this many places
REFRESH_AFTER = timedelta(days=7)
MAX_IN_A_ROW = 5  # this many broken pages in a row is the site, not one bad page
QUERY = {
    "where": "1=1",
    "outFields": "*",
    "returnGeometry": "false",
    "orderByFields": "EstID",
    "resultRecordCount": "2000",
    "f": "json",
}


def list_places(client: PoliteClient) -> dict[str, dict]:
    """EstID -> the fields the county's map has for it."""
    body = client.get_json(LISTING_URL, QUERY)
    if "features" not in body:  # the server reports errors with a 200
        raise PageChanged(f"the map layer answered {str(body)[:200]}")
    if body.get("exceededTransferLimit"):
        raise PageChanged("the list no longer fits in one request")
    return {f["attributes"]["EstID"].strip(): f["attributes"] for f in body["features"]}


def _version(place: dict) -> tuple:
    return place["LastScore"], place["SafetyCategory"]


def fetch_places(
    client: PoliteClient, listing: dict[str, dict], cache: Path, today: date
) -> tuple[list[dict], dict[str, int]]:
    """Every listed place with its inspections, and how many pages were fetched and failed.

    When the site can't show a page we use the copy we saved before. A place we never got is
    left out, and the next pull tries it again.
    """
    have = {}
    for pid, place in listing.items():
        record = _read(cache / f"{pid}.json")
        if record and _version(record["place"]) == _version(place):
            have[pid] = record
    old = sorted(
        (r["fetched"], pid)
        for pid, r in have.items()
        if date.fromisoformat(r["fetched"]) <= today - REFRESH_AFTER
    )
    for _, pid in old[: -(-len(listing) // REFRESH_SHARE)]:
        del have[pid]

    out, fetched, todo = [], 0, len(listing) - len(have)
    failed = in_a_row = 0
    for pid, place in sorted(listing.items()):
        record = have.get(pid)
        if record is None:
            try:
                found = rows(client.get_text(HISTORY_URL + pid))
            except PageChanged as e:
                raise PageChanged(f"{pid}: {e}") from e
            except Unavailable as e:
                log.warning("%s: %s", pid, e)
                failed, in_a_row = failed + 1, in_a_row + 1
                if in_a_row == MAX_IN_A_ROW:
                    raise
                record = _read(cache / f"{pid}.json")
                if record is None:
                    continue
            else:
                in_a_row = 0
                record = {"fetched": today.isoformat(), "place": place, "inspections": found}
                _write(cache / f"{pid}.json", record)
                fetched += 1
                if fetched % 100 == 0:
                    log.info("%d of %d places fetched", fetched, todo)
        # The name and address can change without a new inspection, so the list wins.
        out.append(record | {"place": place})
    return out, {"places_fetched": fetched, "places_failed": failed}
