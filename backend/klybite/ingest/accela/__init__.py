"""Pierce County, WA: a public permit site with a page for each place and a PDF for each
inspection. See SCHEMA.md."""

from __future__ import annotations

SOURCE_SLUG = "us-wa-pierce-accela"
BASE_URL = "https://aca-prod.accela.com/TPCHD"
CODE_SET = "us-wa-2024"
# One request at a time, this many seconds apart.
DELAY = 10.0

# Inspection types as published, in lower case. The county renamed some of them in 2025.
# Only a visit to check on a failed inspection is a follow-up. Compliance visits happen at
# places that passed too, so they don't count against anyone.
INSPECTION_TYPES = {
    "routine inspection": "routine",
    "routine inspection- f&cs": "routine",
    "reinspection with charge": "follow_up",
    "follow up reinspection (chg) - food": "follow_up",
    "complaint inspection (non illness) - f&cs": "complaint",
    "plan review pre-opening inspection nc - f&cs": "pre_opening",
    "pre-opening (closure) f&cs w/chg": "pre_opening",
    "pre-opening inspection with charge": "pre_opening",
    "facility compliance inspection for c of o - f&cs": "pre_opening",
    "change of ownership inspection": "other",
    "compliance order inspection": "other",
    "compliance schedule follow up - (f&cs)": "other",
    "compliance schedule follow up charge - (f&cs)": "other",
    "covid-19 inspection": "other",
    "covid-19 routine inspection": "other",
    "epi inspection": "other",
    "epi investigation ( no charge) - f&cs": "other",
    "inspection - incomplete/screening": "other",
    "inspection - other (f&cs)": "other",
    "other inspection": "other",
}
# How a result starts, in lower case. Some go on with "& Compliance Order Issued".
RESULTS = {
    "meets tpchd minimum health standards": "pass",
    "a reinspection is required": "fail",
    "fse is closed until approved to reopen": "closed",
    "not applicable": "not_applicable",
    "completed": "not_applicable",
    "compliance order issued": "unknown",
}
# The page lists booked visits too, with a date that can be months away.
NO_VISIT = ("scheduled", "rescheduled")


def clean(s: str | None) -> str:
    """One space between words, and none around them."""
    return " ".join((s or "").split())


def inspection_type(published: str) -> str | None:
    """None for a type we haven't seen."""
    return INSPECTION_TYPES.get(clean(published).lower())


def happened(row: dict) -> bool:
    """False for a visit that's only booked, or was moved to another day."""
    return clean(row["result"]).lower() not in NO_VISIT


def result(published: str) -> str | None:
    text = clean(published).lower()
    return next((r for start, r in RESULTS.items() if text.startswith(start)), None)
