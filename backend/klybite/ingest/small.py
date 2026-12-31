"""Counties whose whole list comes in a few requests.

Such a county only needs a `fetch` and a `parse`. `run_small` in run.py does the rest: the
weekly schedule, saving the raw answer, the checks, the ratings, and pausing when a site turns
us away. Bigger sites save each place as it arrives, so they have their own runs.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from klybite.ingest.polite import PoliteClient
from klybite.ingest.staged import StagedEstablishment


class SourceShapeChanged(ValueError):
    """The source isn't laid out the way we know, so nothing of it is used."""


@dataclass(frozen=True)
class Pull:
    staged: list[StagedEstablishment]
    raw_records: list[tuple[str, dict]]  # one per inspection, with its record id
    quality: dict


@dataclass(frozen=True)
class SmallSource:
    slug: str
    fetch: Callable[[PoliteClient], Any]  # anything JSON can hold. It's saved before `parse`
    parse: Callable[[Any, date], Pull]  # raises SourceShapeChanged rather than guess
    delay: float = 2.0  # seconds between requests
    every: timedelta = timedelta(days=7)
