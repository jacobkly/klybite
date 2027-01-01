"""Get the list of places with a search, then each place's page and its inspection reports.

Each place is saved as soon as it's fetched, so a pull that stops partway picks up where it
left off. The list doesn't say what changed, so after the first pull each one fetches the
quarter of the places that were checked longest ago. That finds a new inspection within about
a month. A report is fetched once, since a finished inspection doesn't change.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import date, timedelta
from pathlib import Path

import httpx

from klybite.ingest.envision.crawl import _read, _write
from klybite.ingest.paragon import Portal, page
from klybite.ingest.polite import PoliteClient, refused

log = logging.getLogger(__name__)

DELAY = 3.0  # seconds between requests
SEARCH_LIMIT = 1000  # the site never shows more results than this
REFRESH_SHARE = 4  # each pull refetches 1 in this many places
REFRESH_AFTER = timedelta(days=21)
REPORTS_SINCE = timedelta(days=3 * 366)  # older inspections keep their scores, without details
ON_PAPER = "VCR"  # a correction report the place sends in, so nobody visited
MAX_IN_A_ROW = 5  # this many broken pages in a row is the site, not one bad page


def _search(client: PoliteClient, portal: Portal, extra: str = "") -> dict[str, dict]:
    return page.listing(
        client.get_text(
            f"{portal.base_url}/SearchEstabNT?SearchView"
            f"&Query=[fld_Program]+CONTAINS+kw_Food{extra}"
            "&SearchOrder=4&SearchMax=0&SearchWV=TRUE&SearchFuzzy=FALSE"
        )
    )


def list_places(client: PoliteClient, portal: Portal) -> dict[str, dict]:
    """Place ID -> its name and address, for every food place the site has."""
    found = _search(client, portal)
    if len(found) < SEARCH_LIMIT:
        return found
    if not portal.split_by:
        raise page.PageChanged("the list no longer fits in one search")
    phrase = portal.split_by.replace(" ", "+")
    halves = [
        _search(client, portal, f"+AND+({phrase})"),
        _search(client, portal, f"+AND+NOT+({phrase})"),
    ]
    if any(len(half) >= SEARCH_LIMIT for half in halves):
        raise page.PageChanged("the list no longer fits in two searches")
    return halves[0] | halves[1]


def place_url(portal: Portal, place_id: str) -> str:
    return f"{portal.base_url}/vw_InspectionsPubSumm-NT?OpenView&RestrictToCategory={place_id}"


def report_url(portal: Portal, inspection_id: str) -> str:
    return f"{portal.base_url}/(ag_dspPubDetail)?OpenAgent&pUNID={inspection_id}"


class Crawl:
    def __init__(self, client: PoliteClient, portal: Portal, cache: Path, today: date):
        self.client, self.portal, self.cache, self.today = client, portal, cache, today
        self.counts = {"places_fetched": 0, "pages_failed": 0, "reports_fetched": 0}
        self._in_a_row = 0

    def _try(self, url: str, read: Callable[[str], object]):
        """What the page says, or None when that one page is broken."""
        try:
            found = read(self.client.get_text(url))
        except (httpx.HTTPError, page.PageChanged) as e:
            self.counts["pages_failed"] += 1
            self._in_a_row += 1
            if refused(e) or self._in_a_row == MAX_IN_A_ROW:
                raise
            log.warning("%s: %s", url, e)
            return None
        self._in_a_row = 0
        return found

    def _place(self, place_id: str, saved: dict | None) -> dict | None:
        visits = self._try(place_url(self.portal, place_id), page.inspections)
        if visits is None:
            return saved
        reports = dict(saved["reports"]) if saved else {}
        since = (self.today - REPORTS_SINCE).isoformat()
        for visit in visits:
            if visit["id"] in reports or visit["date"] < since or visit["type"] == ON_PAPER:
                continue
            report = self._try(report_url(self.portal, visit["id"]), page.report)
            if report is not None:
                reports[visit["id"]] = report
                self.counts["reports_fetched"] += 1
        record = {"fetched": self.today.isoformat(), "inspections": visits, "reports": reports}
        _write(self.cache / f"{place_id}.json", record)
        self.counts["places_fetched"] += 1
        if self.counts["places_fetched"] % 100 == 0:
            log.info("%d places fetched", self.counts["places_fetched"])
        return record

    def places(self, listing: dict[str, dict]) -> dict[str, dict]:
        """Every listed place with its inspections. One we never got is left out for now."""
        have = {i: r for i in listing if (r := _read(self.cache / f"{i}.json"))}
        old = sorted(
            (r["fetched"], i)
            for i, r in have.items()
            if date.fromisoformat(r["fetched"]) <= self.today - REFRESH_AFTER
        )
        again = {i for _, i in old[: -(-len(listing) // REFRESH_SHARE)]}
        out = {}
        for place_id, place in sorted(listing.items()):
            record = have.get(place_id)
            if record is None or place_id in again:
                record = self._place(place_id, record)
            if record is not None:
                out[place_id] = record | {"place": place}
        return out
