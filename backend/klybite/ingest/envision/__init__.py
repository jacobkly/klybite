"""County inspection sites that run on EnvisionConnect. See SCHEMA.md.

Each county has its own site with the same API, so a new one is a new entry here.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Portal:
    source_slug: str
    base_url: str
    press_agent: str  # the site's id for its food inspection search
    code_set: str  # the violation code catalog its item numbers come from


SNOHOMISH = Portal(
    source_slug="us-wa-snohomish-envision",
    base_url="https://snohomishonline.envisionconnect.com",
    press_agent="0c75a5fa-3183-4b7c-b28e-a72200ed49a9",
    code_set="us-wa-2024",
)
