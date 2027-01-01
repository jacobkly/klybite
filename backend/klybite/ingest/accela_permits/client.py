"""The public permit pages. They have no API, so this asks for the same pages a person would:
search, open a permit, press the button that shows its inspections, open a report.

Nothing is ever saved or paid for there. The only buttons pressed are the search, the list
download, the inspection list and a report's file name.
"""

from __future__ import annotations

import httpx

from klybite.ingest.accela.client import form
from klybite.ingest.accela_permits import DELAY, Portal
from klybite.ingest.polite import PoliteClient

_MAIN = "ctl00$PlaceHolderMain$"
_SEARCH = _MAIN + "generalSearchForm$"
_EXPORT = _MAIN + "dgvPermitList$gdvPermitList$ctl13$lb4btnExport"


class PermitClient(PoliteClient):
    def __init__(
        self, portal: Portal, *, client: httpx.Client | None = None, delay: float = DELAY, **kw
    ):
        # The list takes the site a few minutes to put together.
        client = client or httpx.Client(timeout=300, follow_redirects=True)
        super().__init__(client=client, delay=delay, **kw)
        self.portal = portal
        self.search_url = (
            f"{portal.base_url}/Cap/CapHome.aspx?module={portal.module}&TabName={portal.module}"
        )
        self.documents_url = (
            f"{portal.base_url}/FileUpload/AttachmentsList.aspx"
            f"?iframeid=ctl00_PlaceHolderMain_attachmentEdit&module={portal.module}"
            "&isInConfirm=False&isdetail=True&isaccountmanager=False&isAdmin=False"
            f"&isPeopleDocument=&agencyCode={portal.agency}&isForConditionDocument=N"
        )
        self._home: str | None = None  # the empty search form, good for many searches

    def _press(self, url: str, page: str, target: str, read, **values: str):
        data = form(page) | values | {"__EVENTTARGET": target, "__EVENTARGUMENT": ""}
        return self._send("POST", url, read, data=data, headers={"Referer": url})

    def listing(self) -> str:
        """Every food permit as CSV: a search for the type, then the site's own download."""
        kind = {
            _MAIN + "ddlSearchType": "0",
            _SEARCH + "ddlGSPermitType": self.portal.permit_type,
        }
        page = self.get_text(self.search_url)
        page = self._press(self.search_url, page, _MAIN + "btnNewSearch", lambda r: r.text, **kind)
        self._press(self.search_url, page, _EXPORT, lambda r: r.text, **kind)
        return self._send(
            "GET",
            f"{self.portal.base_url}/Export2CSV.ashx?flag=1234",
            lambda r: r.content.decode("utf-8-sig"),
            headers={"Referer": self.search_url},
        )

    def _find(self, permit: str) -> tuple[str, str]:
        if self._home is None:
            self._home = self.get_text(self.search_url)
        return self._press(
            self.search_url,
            self._home,
            _MAIN + "btnNewSearch",
            lambda r: (str(r.url), r.text),
            **{
                _MAIN + "ddlSearchType": "0",
                _SEARCH + "ddlGSPermitType": "",
                _SEARCH + "txtGSPermitNumber": permit,
            },
        )

    def permit(self, permit: str) -> tuple[str, str]:
        """The permit's page and its address. A search for a whole number goes right to it."""
        url, page = self._find(permit)
        if "/CapDetail.aspx" not in url:  # an old form, so try once more with a new one
            self._home = None
            url, page = self._find(permit)
        return url, page

    def inspections(self, url: str, page: str, button: str | None = None) -> str:
        """The permit's page again, now with its inspections. `button` turns the page."""
        button = button or _MAIN + "InspectionList$btnRefreshGridView"
        return self._press(url, page, button, lambda r: r.text)

    def documents(self) -> str:
        """The files of the permit that was opened last. The site remembers which one."""
        return self.get_text(self.documents_url)

    def document(self, documents: str, button: str) -> bytes:
        return self._press(self.documents_url, documents, button, lambda r: r.content)
