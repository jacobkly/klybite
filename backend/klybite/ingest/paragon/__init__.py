"""Inspection sites that run on Paragon (inspectionsonline.us). See SCHEMA.md.

Each health department has its own site with the same pages, so a new one is a new entry here.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Portal:
    source_slug: str
    base_url: str
    state: str  # for the addresses, which come without one
    code_set: str  # the violation code catalog its regulation codes come from
    # A search shows 1,000 places at most. With more, it runs once for the pages that have this
    # phrase and once for the ones that do not, so nothing falls between the two.
    split_by: str | None = None


POCATELLO = Portal(
    source_slug="us-id-southeastern-paragon",
    base_url="https://www.inspectionsonline.us/id/bannockpocatello/inspect.nsf",
    state="ID",
    code_set="us-id-food-code",
)
IDAHO_FALLS = Portal(
    source_slug="us-id-eastern-paragon",
    base_url="https://www.inspectionsonline.us/id/bonnevilleidahofalls/inspect.nsf",
    state="ID",
    code_set="us-id-food-code",
    split_by="idaho falls",
)
PORTALS = (POCATELLO, IDAHO_FALLS)
