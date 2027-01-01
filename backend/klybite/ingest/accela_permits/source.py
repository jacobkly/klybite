"""The permit sites, ready for the runner."""

from __future__ import annotations

from datetime import date
from functools import partial
from pathlib import Path

from klybite.ingest.accela_permits import PORTALS, Portal, adapter
from klybite.ingest.accela_permits.client import PermitClient
from klybite.ingest.accela_permits.crawl import Crawl, saved_listing
from klybite.ingest.small import CrawledSource, Pull


def _crawl(client: PermitClient, saved: Path, today: date, force: bool):
    listing = saved_listing(client, saved / "listing.json", today, fresh=force)
    crawler = Crawl(client, saved / "places", today)
    places = crawler.places(sorted(r["Record Number"] for r in listing))
    return {"listing": listing, "places": places}, crawler.counts


def _parse(portal: Portal, answer: dict, today: date) -> Pull:
    staged, quality = adapter.parse(answer["listing"], answer["places"], portal, today)
    records = adapter.raw_records(answer["listing"], answer["places"])
    return Pull(staged, records, quality.as_dict())


SOURCES = tuple(
    CrawledSource(
        slug=portal.source_slug,
        client=partial(PermitClient, portal),
        crawl=_crawl,
        parse=partial(_parse, portal),
    )
    for portal in PORTALS
)
