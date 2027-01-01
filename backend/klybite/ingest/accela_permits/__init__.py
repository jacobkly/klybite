"""Health departments that keep food permits on Accela's standard permit pages, with the
inspection reports attached as PDFs. See SCHEMA.md.

Pierce County also runs on Accela, but with a food lookup of its own. That one is in
`ingest/accela`, and what the two have in common is imported from there.
"""

from __future__ import annotations

from dataclasses import dataclass

# One request at a time, this many seconds apart.
DELAY = 10.0


@dataclass(frozen=True)
class Portal:
    source_slug: str
    base_url: str
    agency: str  # the agency's code on Accela
    module: str  # the part of the site with the food permits
    permit_type: str  # as the search form sends it
    state: str
    code_set: str  # the violation code catalog its report items come from
    statuses: tuple[str, ...]  # permits of places that are open


BOISE = Portal(
    source_slug="us-id-central-accela",
    base_url="https://aca-prod.accela.com/CDH",
    agency="CDH",
    module="EnvHealth",
    permit_type="EnvHealth/Food Retail/Food Facility/Permit",
    state="ID",
    code_set="us-id-inspection-report",
    statuses=("Active", "About to Expire"),
)
PORTALS = (BOISE,)
