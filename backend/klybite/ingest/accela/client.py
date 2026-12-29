"""The county's public permit site. It has no API, so this asks for the same pages a
person would."""

from __future__ import annotations

import html
import re

import httpx

from klybite.ingest.accela import BASE_URL, DELAY
from klybite.ingest.polite import PoliteClient

SEARCH = f"{BASE_URL}/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO"
PLACE = f"{BASE_URL}/GeneralProperty/FoodFacilityInspectionDetail.aspx"
EXPORT = f"{BASE_URL}/Export2CSV.ashx?flag=1234"
REPORT = f"{BASE_URL}/GET_INSP_DOCHandler.ashx"
_FORM = "ctl00$PlaceHolderMain$"
_INPUT = re.compile(r"<input[^>]*>")
_ATTR = re.compile(r'\b(name|value|type)="([^"]*)"')


def form(page: str) -> dict[str, str]:
    """The page's own form values, which the site wants back with the next step."""
    out = {}
    for tag in _INPUT.findall(page):
        a = dict(_ATTR.findall(tag))
        if a.get("name") and a.get("type") in ("hidden", "text"):
            out[html.unescape(a["name"])] = html.unescape(a.get("value", ""))
    return out


class AccelaClient(PoliteClient):
    def __init__(self, *, client: httpx.Client | None = None, delay: float = DELAY, **kw):
        client = client or httpx.Client(timeout=120, follow_redirects=True)
        super().__init__(client=client, delay=delay, **kw)

    def _press(self, page: str, button: str, **values: str) -> str:
        """Press a button on the search page. Nothing is saved there, it only searches."""
        data = form(page) | values | {"__EVENTTARGET": _FORM + button, "__EVENTARGUMENT": ""}
        return self._send("POST", SEARCH, lambda r: r.text, data=data, headers={"Referer": SEARCH})

    def listing(self) -> str:
        """Every food permit as CSV: an empty search, then the site's own download button."""
        page = self.get_text(SEARCH)
        zip_code = _FORM + "refFoodFacilitySearchForm$txtZipCode"
        page = self._press(page, "btnNewSearch", **{zip_code: ""})
        self._press(page, "refFoodFacilityList$gdvRefLicenseeList$gdvRefLicenseeListtop4btnExport")
        return self._send(
            "GET", EXPORT, lambda r: r.content.decode("utf-8-sig"), headers={"Referer": SEARCH}
        )

    @staticmethod
    def place_url(permit: str) -> str:
        return f"{PLACE}?LicenseeNumber={permit}&LicenseeType=Food+Facility"

    def place(self, permit: str) -> str:
        return self.get_text(self.place_url(permit))

    def report(self, permit: str, inspection_id: str) -> bytes:
        """The inspection report PDF, or a web page when the site doesn't have one."""
        return self._send(
            "GET",
            f"{REPORT}?AltId={permit}&InspId={inspection_id}",
            lambda r: r.content,
            headers={"Referer": self.place_url(permit)},
        )
