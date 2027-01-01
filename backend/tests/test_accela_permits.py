"""Boise's permit site: list, permit pages and typed reports. No network, no PDFs.

The markup and the form's lines follow the real site as of Dec 31, 2026. Every place, person
and report is made up. The fake site sends a report as JSON and `lines` turns it into what
pdfplumber reads from the real form."""

import json
import re
from datetime import date, timedelta
from urllib.parse import parse_qs

import httpx
import pytest

from klybite.ingest import pdf
from klybite.ingest.accela_permits import BOISE, adapter, crawl, page, report
from klybite.ingest.accela_permits.client import PermitClient
from klybite.ingest.polite import USER_AGENT

TODAY = date(2026, 12, 31)
CAFE, DINER, CLOSED = (f"EH-FOOD-P-26-00000{n}" for n in (1, 2, 3))
NAME = "Jane Inspector"


def visit(id, day, result="Passed", kind="Routine Inspection"):
    return {"id": str(id), "day": day, "result": result, "kind": kind}


def typed(id, day, out=(), cos=(), repeat=(), purpose="Routine Inspection", only=None):
    """A report as the fake site sends it. `only` are the items on a follow-up's form."""
    return {
        "id": str(id), "day": day, "out": out, "cos": cos, "repeat": repeat,
        "purpose": purpose, "only": only,
    }  # fmt: skip


def lines(data: bytes) -> list[pdf.Line]:
    r = json.loads(data.removeprefix(b"%PDF"))
    result = "Follow-Up Required" if r["out"] else "Passed"
    first = [
        "Facility Name Inspection ID", f"Made Up Cafe {r['id']}",
        "Owner/Operator Inspection Result", f"John Owner {result}",
        "Inspector Name Inspection Date Purpose of Inspection",
        f"{NAME} {r['day']} {r['purpose']}",
    ]  # fmt: skip
    rest = []
    for n in r["only"] or range(1, report.ITEMS + 1):
        ticked = set()
        if n in r["out"]:
            ticked.add("OUT")
        if n in r["cos"]:
            ticked.add("COS")
        if n in r["repeat"]:
            ticked.add("OUT(Repeat)")
        ticked = ticked or {"IN"}
        for box in report.BOXES:
            mark = report.TICKED if box in ticked else report.EMPTY
            rest.append(f"{mark} {box}" + (f" {n:03d} - Some item" if box == "IN" else ""))
        rest.append(f"Comments: {NAME} saw something, call 208-555-0100")
    return [
        pdf.Line(1 if i < len(first) else 2, 20, 300, 10 * i, False, text)
        for i, text in enumerate([*first, *rest])
    ]


def csv_list(rows: dict[str, tuple]) -> str:
    out = ['"Record Number","Record Type","Project Name","Address","Expiration Date","Status",']
    out += [
        f'"{permit}","Long Term Food Permit","{name}","{address}","12/31/2026","{status}",'
        for permit, (name, address, status) in rows.items()
    ]
    return "\r\n".join([*out, out[1]])  # the real one repeats a few rows


def permit_page(permit: str, status="Active") -> str:
    return (
        '<input type="hidden" name="__VIEWSTATE" value="x" />'
        f'<span id="ctl00_PlaceHolderMain_lblPermitNumber" dir="ltr">{permit}</span>'
        '<span id="ctl00_PlaceHolderMain_lblPermitType">Long Term Food Permit</span>'
        f'<span id="ctl00_PlaceHolderMain_lblRecordStatus">{status}</span>'
    )


def inspection_rows(visits: list[dict], total: int, button: str | None) -> str:
    rows = "".join(
        '<tr class="InspectionListRow"><td><table><tr><td>'
        f'<span style="a">{v["result"]}</span> <span style="b">{v["kind"]} ({v["id"]})</span>'
        f'<br><span style="c">Result by: {NAME} on {v["day"]} at 10:00 AM</span>'
        "</td></tr></table></td></tr>"
        for v in visits
    )
    booked = (
        '<tr class="InspectionListRow"><td><table><tr><td><span style="a">08/05/2027 at TBD '
        'Scheduled</span> <span style="b">Routine Inspection (9999)</span></td></tr></table>'
    )
    more = (
        f'<a href="javascript:__doPostBack(&#39;{button}&#39;,&#39;&#39;)">Next &gt;</a>'
        if button
        else ""
    )
    label = "ctl00_PlaceHolderMain_InspectionList_lblInspectionCompleted"
    return f'{booked}<span id="{label}">Completed ({total})</span>{rows}{more}'


def files_page(names) -> str:
    row = "attachmentList_gdvAttachmentList_ctl{n:02d}_{what}"
    return '<table id="attachmentList_gdvAttachmentList">' + "".join(
        f'<a id="{row.format(n=n, what="lnkFileName")}" href="javascript:__doPostBack('
        f'&#39;attachmentList$gdvAttachmentList$ctl{n:02d}$lnkFileName&#39;,&#39;&#39;)">'
        f'<span id="{row.format(n=n, what="lblName")}">{name}</span></a>'
        for n, name in enumerate(names, 2)
    )


class FakeSite:
    def __init__(self, status=200):
        self.permits = {
            CAFE: ("Made Up Cafe", "1017 S  Main ST  UNIT B,  Boise  ID 83706", "Active"),
            DINER: ("Old Diner", "5 Elm ST, Garden City ID 83714-1234", "About to Expire"),
            CLOSED: ("Gone Grill", "1 Oak ST, Boise ID 83702", "Inactive"),
        }
        self.visits = {
            CAFE: [
                visit(107, "11/20/2026", "Passed", "Follow-up Inspection"),
                visit(106, "11/05/2026", "Follow-Up Required"),
                visit(105, "09/01/2026"),
                visit(104, "08/20/2025", "Compliant", "Inspection"),
                visit(103, "08/20/2024", "Compliant", "Inspection"),
                visit(102, "08/20/2023", "Follow Up Inspection Scheduled", "Inspection"),
                visit(101, "08/20/2022", "Compliant", "Inspection"),
            ],
            DINER: [visit(201, "03/01/2026", "Compliant", "Inspection")],
        }
        self.files = {
            CAFE: {
                "SEP_INSPECTIONREPORT_A.PDF": typed(105, "9/1/2026", out=[1]),
                "SEP_INSPECTIONREPORT_B.PDF": typed(
                    106, "11/5/2026", out=[1, 8, 40, 55], cos=[8], repeat=[1]
                ),
                "SEP_INSPECTIONREPORT_C.PDF": typed(
                    107, "11/20/2026", out=[1], purpose="Follow-up Inspection", only=[1, 8]
                ),
                "scan of a permit.PDF": None,
            }
        }
        self.status, self.calls, self.opened = status, [], None
        self.client = PermitClient(
            BOISE,
            client=httpx.Client(transport=httpx.MockTransport(self.handle), follow_redirects=True),
            delay=0,
        )

    def handle(self, request):
        assert request.headers["user-agent"] == USER_AGENT
        if self.status != 200:
            return httpx.Response(self.status)
        path = request.url.path
        sent = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        target = sent.get("__EVENTTARGET", "")
        assert "Pay" not in target and "Fee" not in target
        if path.endswith("Export2CSV.ashx"):
            self.calls.append("list")
            return httpx.Response(200, text=csv_list(self.permits))
        if path.endswith("AttachmentsList.aspx"):
            files = self.files.get(self.opened, {})
            if not target:
                self.calls.append("files")
                return httpx.Response(200, text=files_page(files))
            name = list(files)[int(re.search(r"ctl(\d+)\$lnk", target)[1]) - 2]
            self.calls.append(name)
            return httpx.Response(200, content=b"%PDF" + json.dumps(files[name]).encode())
        if path.endswith("CapHome.aspx"):
            permit = next((v for k, v in sent.items() if k.endswith("PermitNumber")), None)
            if permit:
                return httpx.Response(302, headers={"Location": f"/CDH/CapDetail.aspx?p={permit}"})
            return httpx.Response(200, text="<form></form>")
        self.opened = request.url.params["p"]
        if not target:
            self.calls.append(self.opened)
            return httpx.Response(200, text=permit_page(self.opened))
        return httpx.Response(200, text=self.shown(target))

    def shown(self, target):
        visits = self.visits[self.opened]
        start = int(m[1]) if (m := re.search(r"gvListCompleted\$(\d+)", target)) else 0
        more = f"ctl00$gvListCompleted${start + 5}" if start + 5 < len(visits) else None
        return permit_page(self.opened) + inspection_rows(
            visits[start : start + 5], len(visits), more
        )


@pytest.fixture(autouse=True)
def made_up_pdfs(monkeypatch):
    monkeypatch.setattr(pdf, "lines", lines)


def pulled(site, root, today=TODAY):
    listing = crawl.saved_listing(site.client, root / "listing.json", today, fresh=True)
    crawler = crawl.Crawl(site.client, root / "places", today)
    return listing, crawler.places(sorted(r["Record Number"] for r in listing))


@pytest.fixture
def staged(tmp_path):
    out, quality = adapter.parse(*pulled(FakeSite(), tmp_path), BOISE, TODAY)
    return {e.source_business_id: e for e in out}, quality


def kept(**kw) -> dict:
    data = b"%PDF" + json.dumps(typed(1, "9/1/2026", **kw)).encode()
    return report.keep(data, lines(data))


# --- report ---------------------------------------------------------------------------


def test_a_report_counts_each_repeat_once_more():
    r = report.parse(kept(out=[1, 8, 40, 55], cos=[8], repeat=[1, 55]))
    assert (r.id, r.day) == ("1", date(2026, 9, 1))
    assert (r.risk_factor, r.good_practice) == (3, 3)
    assert [(v.item, v.corrected, v.repeat) for v in r.violations] == [
        ("001", False, True), ("008", True, False), ("040", False, False), ("055", False, True),
    ]  # fmt: skip


def test_names_and_notes_are_never_kept():
    text = json.dumps(kept(out=[1]))
    assert not re.search(r"Jane|John|Cafe|208-|saw something", text)


def test_a_report_we_cant_read_whole_is_left_out():
    with pytest.raises(report.Unread, match="picture"):
        report.parse(report.keep(b"%PDF", []))
    with pytest.raises(report.Unread, match="usual form"):
        report.parse(kept() | {"id": ""})
    with pytest.raises(report.Unread, match="items missing"):
        report.parse(kept(only=[1, 2]))
    with pytest.raises(report.Unread, match="boxes missing"):
        report.parse(kept() | {"items": {"001": ["IN"]}})
    both = kept()
    both["items"]["001"] = ["IN", "OUT", "read"]
    with pytest.raises(report.Unread, match="two answers"):
        report.parse(both)


# --- crawl ----------------------------------------------------------------------------


def test_only_open_places_are_listed_once():
    rows = page.listing(csv_list(FakeSite().permits), BOISE.statuses)
    assert [r["Record Number"] for r in rows] == [CAFE, DINER]
    with pytest.raises(ValueError, match="other columns"):
        page.listing("<html>busy</html>", BOISE.statuses)


def test_every_page_of_inspections_is_read(tmp_path):
    site = FakeSite()
    _, places = pulled(site, tmp_path)
    assert [i["id"] for i in places[CAFE]["page"]["inspections"]] == [
        "107", "106", "105", "104", "103", "102", "101",
    ]  # fmt: skip
    assert NAME not in json.dumps(places)
    # Files are only looked at where a typed report can exist, and scans are never opened
    assert site.calls.count("files") == 1 and "scan of a permit.PDF" not in site.calls


def test_inspections_that_dont_add_up_are_not_saved(tmp_path):
    site = FakeSite()
    site.visits[CAFE][6] = site.visits[CAFE][5]  # the same one twice, so one is missing
    _, places = pulled(site, tmp_path)
    assert set(places) == {DINER} and not (tmp_path / "places" / f"{CAFE}.json").exists()


def test_a_report_is_opened_once(tmp_path):
    site = FakeSite()
    pulled(site, tmp_path)
    site.calls.clear()
    pulled(site, tmp_path, TODAY + timedelta(days=21))
    assert site.calls == ["list", CAFE]  # a quarter of the places, and nothing new to open


def test_a_new_inspection_brings_its_report(tmp_path):
    site = FakeSite()
    pulled(site, tmp_path)
    site.visits[CAFE].insert(0, visit(108, "01/10/2027"))
    site.files[CAFE]["SEP_INSPECTIONREPORT_D.PDF"] = typed(108, "1/10/2027")
    site.calls.clear()
    _, places = pulled(site, tmp_path, TODAY + timedelta(days=21))
    assert site.calls == ["list", CAFE, "files", "SEP_INSPECTIONREPORT_D.PDF"]
    assert len(places[CAFE]["page"]["inspections"]) == 8


# --- staged records -------------------------------------------------------------------


def test_a_place(staged):
    cafe, diner = staged[0][CAFE], staged[0][DINER]
    assert (cafe.name, cafe.address_line1) == ("Made Up Cafe", "1017 S Main ST UNIT B")
    assert (cafe.locality, cafe.region, cafe.postal_code) == ("Boise", "ID", "83706")
    assert (diner.locality, diner.postal_code) == ("Garden City", "83714")
    assert (cafe.establishment_type, cafe.native_type) == ("other", "Long Term Food Permit")


def test_our_counts_are_never_shown_as_the_departments(staged):
    for i in staged[0][CAFE].inspections:
        assert (i.score, i.score_direction, i.red_points, i.blue_points) == (None,) * 4
    by_id = {i.source_inspection_id.split(":")[1]: i for i in staged[0][CAFE].inspections}
    worst = by_id["106"]
    assert (worst.red_points_low, worst.red_points_high) == (3, 3)  # 1, its repeat and 8
    assert worst.blue_points_worked_out == 2
    assert (worst.native_result, worst.result_normalized) == ("Follow-Up Required", "fail")
    assert [v.native_code for v in worst.violations] == ["001", "008", "040", "055"]
    assert by_id["104"].red_points_low is None and by_id["104"].result_normalized == "pass"


def test_a_follow_up_only_has_its_result(staged):
    again = staged[0][CAFE].inspections[-1]
    assert (again.inspection_type, again.result_normalized) == ("follow_up", "pass")
    assert again.violations == () and again.red_points_low is None


def test_reports_that_disagree_with_the_page_are_left_out(tmp_path):
    site = FakeSite()
    site.files[CAFE]["SEP_INSPECTIONREPORT_A.PDF"]["day"] = "9/2/2026"
    site.files[CAFE]["SEP_INSPECTIONREPORT_E.PDF"] = typed(106, "11/5/2026", out=[2])
    (cafe, _), quality = adapter.parse(*pulled(site, tmp_path), BOISE, TODAY)
    assert all(i.red_points_low is None and not i.violations for i in cafe.inspections)
    assert quality.as_dict()["reports_unread"] == {
        "the page shows another day": 1, "two reports that disagree": 1,
    }  # fmt: skip


def test_what_we_dont_know_is_counted(tmp_path):
    site = FakeSite()
    site.permits = {DINER: ("Old Diner", "somewhere", "Active")}
    site.visits[DINER] = [
        visit(3, "01/05/2027"), visit(2, "02/01/2026", "Odd", "Surprise"),
        visit(1, "01/01/2026", "Rescheduled"),
    ]  # fmt: skip
    (diner,), quality = adapter.parse(*pulled(site, tmp_path), BOISE, TODAY)
    unknown = quality.as_dict()["unknown_values"]
    assert set(unknown) == {"address", "date", "inspection_type", "result"}
    (only,) = diner.inspections
    assert (only.inspection_type, only.result_normalized) == ("other", "unknown")


def test_raw_records_have_no_names(tmp_path):
    records = dict(adapter.raw_records(*pulled(FakeSite(), tmp_path)))
    assert len(records) == 2 + 8 and NAME not in json.dumps(records)
    (one,) = records[f"inspection:{CAFE}:106"]["reports"]
    assert one["items"]["001"] == ["OUT", "OUT(Repeat)", "read"]
