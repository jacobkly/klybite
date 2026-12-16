"""The public search API behind a county's EnvisionConnect inspection site."""

from __future__ import annotations

from klybite.ingest.envision import Portal
from klybite.ingest.polite import PoliteClient

CAP = 50  # a search never returns more rows than this, and doesn't say it was cut


class EnvisionClient(PoliteClient):
    def __init__(self, portal: Portal, *, delay: float = 2.0, **kw):
        super().__init__(delay=delay, **kw)
        self.portal = portal

    def _url(self, endpoint: str) -> str:
        return f"{self.portal.base_url}/api/pressAgentClient/{endpoint}"

    def _params(self, **more: str) -> dict[str, str]:
        return {"PressAgentOid": self.portal.press_agent, **more}

    def search(self, *, name: str | None = None, zip_code: str | None = None) -> list[dict]:
        """Places whose name and ZIP code start with these. At most CAP of them."""
        return self.post_json(
            self._url("searchFacilities"),
            {"FacilityName": name, "StreetName": None, "City": None, "Zip": zip_code},
            self._params(),
        )

    def programs(self, facility_id: str) -> list[dict]:
        """The permits at a place. A grocery store can have one for each counter."""
        return self.get_json(self._url("programs"), self._params(FacilityId=facility_id))

    def inspections(self, program_id: str) -> list[dict]:
        """A permit's inspections from about the last three years, with violations."""
        return self.get_json(self._url("inspections"), self._params(ProgramId=program_id))
