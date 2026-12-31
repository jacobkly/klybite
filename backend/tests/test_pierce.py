"""Pierce County's permit site: list, place pages and PDF reports. No network.

Real reports name inspectors and staff, so these tests draw their own, laid out like the real
ones. The page markup and the rows of the list follow the real site as of Dec 28, 2026.
"""

import csv
import io
import shutil
import subprocess
from datetime import date, timedelta
from decimal import Decimal

import httpx
import pdfplumber
import pytest

from klybite.ingest import pdf
from klybite.ingest.accela import adapter, client, crawl, inspection_type, page, report, result
from klybite.ingest.polite import USER_AGENT

TODAY = date(2026, 12, 28)
KNOWN = adapter.items(adapter.CODE_SET)
CAFE, DINER, TRUCK = "PR0000001", "PR0000002", "FEP2026-00003"
MEETS = "Meets TPCHD Minimum Health Standards"
CLOSED = "FSE is Closed Until Approved to Reopen by TPCHD & Pre-opening Required"
ROUTINE = "Routine Inspection- F&CS"
RAW_MEAT = "1400 Raw meats below or away from ready-to-eat food; species separated."
WARM = "2110 Proper cold holding temperatures (5 pts if 42F to 45F)."
SURFACES = "4200 Food-contact surfaces maintained, cleaned, sanitized"


# --- made-up reports ------------------------------------------------------------------


def draw(*pages, boxes=()) -> bytes:
    """A small PDF. Each page is a list of (x, y from the top, bold, text). `boxes` are the
    (x, y from the top, width, height) of the cells of a form on every page."""
    lines = "".join(f"{x} {792 - y - h} {w} {h} re S\n" for x, y, w, h in boxes)
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Count {len(pages)} /Kids "
        f"[{' '.join(f'{5 + 2 * i} 0 R' for i in range(len(pages)))}] >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    ]
    for i, texts in enumerate(pages):
        stream = lines + "\n".join(
            f"BT /F{2 if bold else 1} 8 Tf {x} {792 - y} Td "
            f"({text.replace('(', '\\(').replace(')', '\\)')}) Tj ET"
            for x, y, bold, text in texts
        )
        objects += [
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {6 + 2 * i} 0 R "
            "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>",
            f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
        ]
    out, offsets = "%PDF-1.4\n", []
    for n, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{n} 0 obj\n{body}\nendobj\n"
    table = "".join(f"{o:010d} 00000 n \n" for o in offsets)
    size = len(objects) + 1
    out += f"xref\n0 {size}\n0000000000 65535 f \n{table}trailer\n<< /Size {size} /Root 1 0 R >>\n"
    return (out + f"startxref\n{out.rindex('xref')}\n%%EOF").encode()


def a_report(permit=CAFE, day="12/01/2026", red=0, blue=0, *found, total=None) -> bytes:
    """`found` is the bold text of each violation, a list when it's printed on two lines."""
    total = red + blue if total is None else total
    first = [
        (27, 60, False, f"Program ID: {permit}"),
        (24, 120, False, "DATE TIME IN ELAPSED TIME TOTAL POINTS RED POINTS REPEAT RED Inspection"),
        (24, 132, False, f"{day} 11:04 am 46 min {total} {red} 0 694654"),
        (19, 500, False, f".15 IN OUT Proper preparation of raw shell eggs 5 Red Points {red}"),
        (19, 700, False, f".39 Single-use articles properly stored 3 Blue Points {blue}"),
    ]
    second, y = [(230, 20, True, "OBSERVATIONS AND CORRECTIVE ACTIONS")], 100
    for v in found:
        for n, text in enumerate([v] if isinstance(v, str) else v):
            second.append((56 if n else 31, y, True, text))
            y += 10
        second.append((56, y + 5, False, "Jane Inspector saw this at 555-0100. 5"))
        y += 40
    second += [
        (21, 690, True, "Inspection Comments:"),
        (31, 705, True, "0200 Not a violation, only a comment 5"),
    ]
    return draw(first, second)


def read(data: bytes):
    return report.parse(report.keep(data, pdf.lines(data)), KNOWN)


def test_a_report_with_violations():
    data = a_report(CAFE, "05/28/2026", 10, 5, [RAW_MEAT[:28] + " 5", RAW_MEAT[29:]], f"{WARM} 5",
                    f"{SURFACES} 5")  # fmt: skip
    r = read(data)
    assert (r.permit, r.day, r.total, r.red, r.blue) == (CAFE, date(2026, 5, 28), 15, 10, 5)
    assert [(v.code, v.item, v.points) for v in r.violations] == [
        ("1400", "14", 5), ("2110", "21", 5), ("4200", "42", 5),
    ]  # fmt: skip
    assert r.violations[0].title == RAW_MEAT[5:]


def test_a_perfect_report():
    r = read(a_report())
    assert r.total == r.red == r.blue == 0 and r.violations == ()


def test_names_and_notes_are_never_kept():
    data = a_report(CAFE, "05/28/2026", 5, 0, f"{RAW_MEAT} 5")
    assert "Jane" in " ".join(ln.text for ln in pdf.lines(data))
    kept = str(report.keep(data, pdf.lines(data)))
    assert "Jane" not in kept and "comment" not in kept and "Raw meats" in kept


@pytest.mark.parametrize(
    "data, why",
    [
        (a_report(CAFE, "05/28/2026", 5, 0), "the violations don't add up"),
        (a_report(CAFE, "05/28/2026", 5, 0, f"{RAW_MEAT} 5", total=9), "the totals disagree"),
        (a_report(CAFE, "05/28/2026", 4, 0, f"{RAW_MEAT} 4"), "points the state form doesn't have"),
        (
            a_report(CAFE, "05/28/2026", 5, 0, "9900 No such item 5"),
            "points the state form doesn't",
        ),
        (draw([(27, 60, False, "Risk Control Plan")]), "not the usual form"),
        (draw([]), "a picture with no text"),
    ],
)
def test_a_report_that_doesnt_add_up_isnt_used(data, why):
    with pytest.raises(report.Unread, match=why):
        read(data)


@pytest.mark.parametrize(
    "data, why",
    [
        (b"<html>Accela Citizen Access</html>", "not a PDF"),
        (b"%PDF-1.4 cut off here", "broken PDF"),
        (b"%PDF" + b" " * pdf.MAX_BYTES, "too big"),
        (draw(*[[]] * (pdf.MAX_PAGES + 1)), "too many pages"),
    ],
)
def test_files_we_wont_open(data, why):
    with pytest.raises(pdf.Unreadable, match=why):
        pdf.lines(data)


# --- reports that are pictures --------------------------------------------------------


def scan(data: bytes) -> bytes:
    """The same report as pictures of its pages."""
    with pdfplumber.open(io.BytesIO(data)) as doc:
        first, *rest = [p.to_image(resolution=200).original.convert("L") for p in doc.pages]
    out = io.BytesIO()
    first.save(out, "PDF", resolution=200, save_all=True, append_images=rest)
    return out.getvalue()


def seen(values, *left, page=2) -> list[pdf.Line]:
    """What OCR gives: loose lines, no bold, and none of the headings."""
    out, top = [pdf.Line(1, 24, 580, 132, None, values)], 60
    for text in left:
        goes_on = text.startswith("  ")
        top += 11 if goes_on else 40
        out.append(pdf.Line(page, 56 if goes_on else 31, 580, top, None, text.strip()))
    return out


def read_picture(*args):
    return report.parse(report.keep(b"", seen(*args), ocr=True), KNOWN)


def test_words_at_the_same_height_are_one_line():
    head = "level\tpage_num\tleft\ttop\twidth\theight\tconf\ttext\n"
    rows = [(2000, 402, 50, 30, "5"), (125, 400, 200, 40, "1400"), (400, 405, 90, 38, 'Raw"'),
            (100, 300, 2, 400, "|"), (125, 460, 200, 40, "next")]  # fmt: skip
    tsv = head + "".join(f"5\t1\t{a}\t{b}\t{c}\t{d}\t90\t{t}\n" for a, b, c, d, t in rows)
    found = pdf.words_to_lines(2, tsv + "1\t1\t0\t0\t2550\t3300\t-1\t\n")
    assert [(ln.text, ln.x0, ln.bold) for ln in found] == [
        ('1400 Raw" 5', 30, None),
        ("next", 30, None),
    ]


def test_a_picture_with_violations():
    r = read_picture(
        "12/01/2026 11:04 am 1 hr 6 min 40 35 0 694654",
        "1100 Proper disposition of returned, unsafe, or contaminated food; proper date 10",
        "  marking procedures for food at high risk for Listeria.",
        "  Proper talk with Jane Inspector",
        "2120 Proper cold ho1ding temperatures (10 pts if more than 45F),",
        "1400 Raw meats below or away from ready-to-eat food; species separated.",
        "1720 Jane Inspector called 555-0100 25",
        "2500 Toxic substances properly identified, stored, used. 10",
        "4200 Food-contact surfaces maintained, cleaned, sanitized.",
    )
    assert (r.permit, r.id, r.day) == (None, "694654", date(2026, 12, 1))
    assert (r.total, r.red, r.blue) == (40, 35, 5)
    assert [(v.code, v.points) for v in r.violations] == [
        ("1100", 10), ("2120", 10), ("1400", 5), ("2500", 10), ("4200", 5),
    ]  # fmt: skip
    assert r.violations[0].title.endswith(
        "date marking procedures for food at high risk for Listeria."
    )


def test_notes_in_a_picture_are_never_kept():
    kept = report.keep(b"", seen(
        "12/01/2026 11:04 am 46 min 0 0 0 694654 Jane",
        "1600 Jane Inspector 5",
        "1600 Proper cooling procedures. 25",
        "  Jane Inspector saw chicken cooling",
    ), ocr=True)  # fmt: skip
    assert "Jane" not in str(kept) and "values" not in kept and len(kept["violations"]) == 1


@pytest.mark.parametrize(
    "values, left, why",
    [
        ("12/01/2026 11:04 am 46 min 25 25 0 694654", [], "the violations don't add up"),
        ("12/01/2026 11:04 am 46 min 5 25 0 694654", [], "the totals disagree"),
        ("12/81/2026 11:04 am 46 min 0 0 0 694654", [], "not the usual form"),
        ("12/01/2026 11:04 am 46 min O 0 0 694654", [], "not the usual form"),
        # Two values fit the form, and nothing on the page says which.
        (
            "12/01/2026 11:04 am 46 min 10 10 0 694654",
            ["2120 Proper cold holding temperatures"],
            "points the state form doesn't have",
        ),
    ],
)
def test_a_picture_that_doesnt_add_up_isnt_used(values, left, why):
    with pytest.raises(report.Unread, match=why):
        read_picture(values, *left)


@pytest.mark.parametrize(
    "error, why",
    [
        (FileNotFoundError(), "isn't installed"),
        (subprocess.TimeoutExpired("tesseract", 1), "tesseract failed"),
    ],
)
def test_without_tesseract_a_picture_is_tried_again_later(monkeypatch, tmp_path, error, why):
    def run(*args, **kwargs):
        raise error

    monkeypatch.setattr(pdf.subprocess, "run", run)
    site = FakeSite()
    site.reports["13"] = scan(site.reports["13"])
    _, places, _ = pull(site, tmp_path)
    assert why in places[CAFE]["reports"]["13"]["error"]


MISREAD = RAW_MEAT.replace("meats", "rneats")


def as_picture(monkeypatch, day="12/01/2026", id="13", title=MISREAD):
    """The cafe's newest report as a picture, with OCR's mistakes in it."""
    monkeypatch.setattr(
        pdf, "ocr", lambda data: seen(f"{day} 11:04 am 46 min 10 10 0 {id}", title, f"{WARM} 5")
    )
    site = FakeSite()
    site.reports["13"] = scan(site.reports["13"])
    site.reports["21"] = a_report(DINER, "12/10/2026", 5, 0, f"{WARM} 5")
    return site


def test_a_pictures_titles_come_from_reports_with_text(monkeypatch, tmp_path):
    places, quality = staged(as_picture(monkeypatch), tmp_path)
    newest = places[CAFE].inspections[-1]
    assert [v.original_text for v in newest.violations] == [RAW_MEAT[5:], WARM[5:]]
    assert (quality["reports_read"], quality["reports_ocr"]) == (4, 1)


@pytest.mark.parametrize(
    "change, why",
    [
        ({"id": "14"}, "another inspection's report"),
        ({"day": "12/02/2026"}, "another inspection's report"),
        ({"title": "2500 Toxic substances properly identified, stored, used. 5"}, "add up|have"),
        ({"title": "1300 Food contact surfaces cleaned and sanitized; no cross contamination 5"},
         "add up|have|check"),
    ],
)  # fmt: skip
def test_a_picture_that_disagrees_leaves_the_points_empty(monkeypatch, tmp_path, change, why):
    places, quality = staged(as_picture(monkeypatch, **change), tmp_path)
    assert places[CAFE].inspections[-1].score is None
    (reason,) = quality["reports_unread"]
    assert any(w in reason for w in why.split("|"))


@pytest.mark.skipif(not shutil.which("tesseract"), reason="needs tesseract")
def test_reading_a_real_picture():
    data = scan(a_report(CAFE, "05/28/2026", 15, 5, f"{RAW_MEAT} 5",
                         "2120 Proper cold holding temperatures (10 pts if more than 45F). 10",
                         f"{SURFACES} 5"))  # fmt: skip
    assert pdf.lines(data) == []
    kept = report.keep(data, pdf.ocr(data), ocr=True)
    r = report.parse(kept, KNOWN)
    assert (r.id, r.day, r.total, r.red, r.blue) == ("694654", date(2026, 5, 28), 20, 15, 5)
    assert [(v.item, v.points) for v in r.violations] == [("14", 5), ("21", 10), ("42", 5)]
    assert "Jane" not in str(kept)


# --- a made-up site -------------------------------------------------------------------


def row(id, day="12/01/2026", type=ROUTINE, result=MEETS):
    return {"id": id, "day": day, "type": type, "result": result}


def place_page(permit, rows=(), name="MADE UP CAFE", score="", grade="") -> str:
    def span(id, text):
        return f'<span id="ctl00_PlaceHolderMain_{id}" class="x">{text}</span>'

    out = [
        '<span id="ctl00_HeaderNavigation_lblTitle">Food</span>',
        span("lblPropertyInfo", name.replace("&", "&amp;")),
        span("foodFacilityGeneralInfo_lblLicenseeNumberValue", permit),
        span("foodFacilityGeneralInfo_lblAddressValue", "9 A St<br/> Tacoma&nbsp;WA&nbsp;98402"),
        span("lblLastInspectionDateValue", rows[0]["day"] if rows else ""),
        span("lblScoreValue", score),
        span("lblGradeValue", grade),
    ]
    for n, r in enumerate(rows, 2):
        at = f"inspectionPreviousItemList_gdvPreviousInspectionList_ctl{n:02d}_lblInspection"
        out += [
            span(at + "Date", f"\n  {r['day']}\n"),
            span(at + "TypeText", r["type"].replace("&", "&amp;")),
            span(at + "Result", r["result"].replace("&", "&amp;")),
            span(at + "ID", r["id"]),
        ]
    return "<html>" + "\n".join(out) + "</html>"


def listed(permit, kind="1020 - 0-25 Seats FE", name="MADE UP CAFE", city="Tacoma", zip="98402"):
    address = f"9 A St      STE 2      {city} WA {zip}      United States"
    return [name, kind, permit, address, city, zip, ""]


class FakeSite:
    """Serves the list, the pages and the reports, and remembers what it was asked."""

    def __init__(self):
        self.listing = [
            listed(CAFE),
            listed(DINER, "1022 - 75+ Seats FE", "MADE UP DINER", "Puyallup", "98371"),
            listed(TRUCK, "1019 - Mobile Food Unit - High Risk", "TACO & CO"),
            listed("INWSTP-1", "Pool"),
        ]
        self.pages = {
            CAFE: {
                "rows": [
                    row("13"),
                    row("12", "03/01/2026"),
                    row("11", "02/01/2020", "Routine Inspection"),
                ],
                "score": "10",
                "grade": "Great",
            },
            DINER: {
                "rows": [
                    row("22", "12/20/2026", "Reinspection With Charge"),
                    row("21", "12/10/2026", result=CLOSED),
                    row("20", "01/10/2026"),
                ],
                "score": "0",
                "grade": "Okay",
            },
            TRUCK: {"rows": [], "name": "TACO & CO"},
        }
        self.reports = {
            "13": a_report(CAFE, "12/01/2026", 10, 5, f"{RAW_MEAT} 5", f"{WARM} 5",
                           f"{SURFACES} 5"),
            "12": a_report(CAFE, "03/01/2026", 0, 0),
            "21": a_report(DINER, "12/10/2026", 10, 0, f"{WARM} 10"),
            "20": a_report(DINER, "01/10/2026", 5, 0, f"{RAW_MEAT} 5"),
        }  # fmt: skip
        self.fail = {}  # permit or inspection id -> status
        self.calls = []
        self.client = client.AccelaClient(
            client=httpx.Client(transport=httpx.MockTransport(self.answer), follow_redirects=True),
            delay=0,
            retries=1,
            sleep=lambda s: None,
        )

    def answer(self, r: httpx.Request) -> httpx.Response:
        assert r.headers["User-Agent"] == USER_AGENT
        q, path = r.url.params, r.url.path.rsplit("/", 1)[-1]
        if path == "PropertyLookUp.aspx":
            self.calls.append("search")
            if r.method == "POST":
                form = dict(httpx.QueryParams(r.content.decode()))
                assert form["__VIEWSTATE"] == "a+b=" and "referer" in r.headers
                self.calls[-1] = form["__EVENTTARGET"].rsplit("$", 1)[-1]
            return httpx.Response(200, text='<input type="hidden" name="__VIEWSTATE" value="a+b=">')
        if path == "Export2CSV.ashx":
            assert "referer" in r.headers
            out = io.StringIO()
            csv.writer(out).writerows([[*page.COLUMNS, ""], *self.listing])
            return httpx.Response(200, content=out.getvalue().encode("utf-8-sig"))
        key = q.get("InspId") or q["LicenseeNumber"]
        self.calls.append(key)
        if key in self.fail:
            return httpx.Response(self.fail[key])
        if "InspId" in q:
            assert q["AltId"] in r.headers["referer"]
            return httpx.Response(200, content=self.reports.get(key, b"<html>Home</html>"))
        return httpx.Response(200, text=place_page(key, **self.pages[key]))


def pull(site, root, today=TODAY, fresh=True):
    listing = crawl.saved_listing(site.client, root / "listing.json", today, fresh=fresh)
    crawler = crawl.Crawl(site.client, root / "places", today)
    return listing, crawler.places(adapter.permits(listing)), crawler.counts


def staged(site, root):
    listing, places, _ = pull(site, root)
    found, quality = adapter.parse(listing, places)
    return {e.source_business_id: e for e in found}, quality.as_dict()


# --- the list and the pages -----------------------------------------------------------


def test_the_list_comes_from_an_empty_search(tmp_path):
    site = FakeSite()
    rows = page.listing(site.client.listing())
    assert site.calls == ["search", "btnNewSearch", "gdvRefLicenseeListtop4btnExport"]
    assert adapter.permits(rows) == [TRUCK, CAFE, DINER]


def test_a_list_with_other_columns_is_refused():
    with pytest.raises(ValueError, match="other columns"):
        page.listing("<html>Sorry</html>")


def test_a_place_page():
    rows = [row("13"), row("12", "03/01/2026", "Other Inspection", "Completed")]
    p = page.place(place_page(CAFE, rows, "A & B", "10", "Great"), CAFE)
    assert (p["name"], p["score"], p["grade"]) == ("A & B", "10", "Great")
    assert p["address"] == "9 A St Tacoma WA 98402"
    assert p["inspections"][0] == {
        "id": "13", "date": "2026-12-01", "type": ROUTINE, "result": MEETS,
    }  # fmt: skip
    assert [r["id"] for r in p["inspections"]] == ["13", "12"]


def test_another_places_page_is_refused():
    with pytest.raises(page.NotAPlacePage):
        page.place(place_page(DINER), CAFE)
    with pytest.raises(page.NotAPlacePage):
        page.place("<html>Something went wrong</html>", CAFE)


@pytest.mark.parametrize(
    "published, kind",
    [
        ("FOLLOW  UP REINSPECTION (CHG) - Food", "follow_up"),
        ("Routine Inspection", "routine"),
        ("Compliance Schedule Follow Up - (F&CS)", "other"),
        ("Something new", None),
    ],
)
def test_inspection_types(published, kind):
    assert inspection_type(published) == kind


def test_results_go_by_how_they_start():
    assert result(MEETS + " & Compliance Order Issued") == "pass"
    assert result("A REINSPECTION IS REQUIRED") == "fail"
    assert result(CLOSED) == "closed" and result("Something new") is None


# --- the slow pull --------------------------------------------------------------------


def test_only_recent_routine_inspections_have_their_report_fetched(tmp_path):
    site = FakeSite()
    _, places, counts = pull(site, tmp_path)
    assert site.calls[3:] == [TRUCK, CAFE, "13", "12", DINER, "21", "20"]
    assert counts == {"pages_fetched": 3, "pages_failed": 0, "reports_fetched": 4}
    assert set(places[CAFE]["reports"]) == {"13", "12"}
    assert not any(b"Jane" in f.read_bytes() for f in tmp_path.rglob("*.*") if f.is_file())


def test_a_pull_picks_up_where_it_left_off(tmp_path):
    site = FakeSite()
    site.fail = {DINER: 403}
    with pytest.raises(httpx.HTTPStatusError):
        pull(site, tmp_path)
    site.fail, site.calls = {}, []
    pull(site, tmp_path, fresh=False)
    assert site.calls == [DINER, "21", "20"]


def test_each_pull_refetches_the_oldest_quarter(tmp_path):
    site = FakeSite()
    site.pages |= {f"PR900000{i}": {} for i in range(5)}
    site.listing += [listed(f"PR900000{i}") for i in range(5)]  # 8 places now
    pull(site, tmp_path)
    week = [TODAY + timedelta(days=d) for d in (7, 21, 28, 35, 42, 49)]
    asked = []
    for day in week:
        site.calls = []
        pull(site, tmp_path, day)
        asked.append([c for c in site.calls if c in site.pages])
    assert [len(a) for a in asked] == [0, 2, 2, 2, 2, 2]
    assert sorted(sum(asked[1:5], [])) == sorted(site.pages) and asked[5] == asked[1]


def test_a_report_we_already_read_isnt_fetched_again(tmp_path):
    site = FakeSite()
    del site.reports["12"]  # comes back as a web page
    _, places, _ = pull(site, tmp_path)
    assert places[CAFE]["reports"]["12"] == {"error": "not a PDF"}
    site.calls = []
    pull(site, tmp_path, TODAY + timedelta(days=30))
    pull(site, tmp_path, TODAY + timedelta(days=60))
    pull(site, tmp_path, TODAY + timedelta(days=90))
    assert "13" not in site.calls and "12" in site.calls


@pytest.mark.parametrize(
    "answer, why",
    [
        (b"<script>alert('No documents were found for inspection 12 !');</script>",
         "the county has no report"),
        (b"<html>An error has occurred. ... exceeds the value set on the maxJsonLength property.",
         "too big for the county's own site"),
        (b"<html>Home</html>", "not a PDF"),
    ],
)  # fmt: skip
def test_why_there_is_no_report(tmp_path, answer, why):
    site = FakeSite()
    site.reports["12"] = answer
    _, places, _ = pull(site, tmp_path)
    assert places[CAFE]["reports"]["12"] == {"error": why}


@pytest.mark.parametrize("words", ["Scheduled", "Rescheduled"])
def test_a_visit_that_hasnt_happened_isnt_an_inspection(tmp_path, words):
    site = FakeSite()
    site.pages[CAFE]["rows"].insert(0, row("14", "03/04/2027", result=words))
    site.pages[CAFE] |= {"score": "0", "grade": ""}  # the site clears both
    places, quality = staged(site, tmp_path)
    assert "14" not in site.calls
    assert [i.source_inspection_id[-2:] for i in places[CAFE].inspections] == ["11", "12", "13"]
    assert places[CAFE].inspections[-1].red_points == 10  # that 0 isn't this one's score
    assert quality["reports_unread"] == {} and quality["unknown_values"] == {}


def test_a_visit_counts_once_it_has_happened(tmp_path):
    site = FakeSite()
    site.pages[CAFE]["rows"][0]["result"] = "Scheduled"
    assert len(staged(site, tmp_path)[0][CAFE].inspections) == 2
    site.pages[CAFE]["rows"][0]["result"] = MEETS
    for _ in range(2):  # each pull opens one of the three pages again
        listing, places, _ = pull(site, tmp_path, TODAY + timedelta(days=30))
    found = {e.source_business_id: e for e in adapter.parse(listing, places)[0]}
    assert found[CAFE].inspections[-1].red_points == 10


def test_one_broken_page_doesnt_stop_the_pull(tmp_path):
    site = FakeSite()
    site.fail = {CAFE: 500}
    _, places, counts = pull(site, tmp_path)
    assert set(places) == {TRUCK, DINER} and counts["pages_failed"] == 1

    site.fail = {k: 500 for k in site.pages}
    site.listing += [listed(f"PR900000{i}") for i in range(5)]
    site.fail |= {f"PR900000{i}": 500 for i in range(5)}
    with pytest.raises(httpx.HTTPStatusError):
        pull(site, tmp_path / "again")
    assert len([c for c in site.calls if c in site.fail]) >= crawl.MAX_IN_A_ROW


def test_older_inspections_stay_when_the_page_is_full():
    old = [{"id": "1", "date": "2024-01-01"}, {"id": "9", "date": "2026-01-01"}]
    full = [{"id": str(i), "date": f"2025-01-{i:02d}"} for i in range(20, 10, -1)]
    assert [r["id"] for r in crawl.merge(full, old)][-2:] == ["11", "1"]
    assert crawl.merge(full[:9], old) == full[:9]  # room to spare, so they were taken down


# --- what comes out -------------------------------------------------------------------


def test_places(tmp_path):
    places, quality = staged(FakeSite(), tmp_path)
    cafe, truck = places[CAFE], places[TRUCK]
    assert cafe.address_line1 == "9 A St STE 2" and cafe.published_rating == "Great"
    assert (cafe.locality, cafe.region, cafe.postal_code) == ("Tacoma", "WA", "98402")
    assert (cafe.establishment_type, cafe.risk_level) == ("restaurant", "unknown")
    assert (truck.establishment_type, truck.risk_level) == ("food_truck", "high")
    assert truck.name == "TACO & CO" and truck.published_rating == "" and truck.inspections == ()
    assert quality == {
        "unknown_values": {}, "other_permits": 1, "reports_read": 4, "reports_ocr": 0,
        "reports_unread": {},
    }  # fmt: skip


def test_inspections(tmp_path):
    places, _ = staged(FakeSite(), tmp_path)
    old, clean_, newest = places[CAFE].inspections
    assert (newest.score, newest.red_points, newest.blue_points) == (15, 10, 5)
    assert [(v.native_code, v.severity, v.points) for v in newest.violations] == [
        ("14", "critical", 5), ("21", "critical", 5), ("42", "non_critical", 5),
    ]  # fmt: skip
    assert clean_.score == clean_.red_points == Decimal(0)
    assert old.score is None and old.red_points is None  # too old for its report
    _, closed, again = places[DINER].inspections
    assert closed.closed_business and closed.result_normalized == "closed"
    assert again.inspection_type == "follow_up" and not again.closed_business


@pytest.mark.parametrize(
    "change, why",
    [
        (lambda s: s.pages[CAFE].update(score="0"), "the page shows another score"),
        (lambda s: s.reports.update({"13": s.reports["12"]}), "another inspection's report"),
        (lambda s: s.reports.update({"13": b"<html>"}), "not a PDF"),
        (lambda s: s.fail.update({"13": 500}), "the site failed"),
    ],
)
def test_a_report_that_disagrees_leaves_the_points_empty(tmp_path, change, why):
    site = FakeSite()
    change(site)
    places, quality = staged(site, tmp_path)
    i = places[CAFE].inspections[-1]
    assert i.score is None and i.red_points is None and i.violations == ()
    assert i.native_result == MEETS and i.result_normalized == "pass"
    assert quality["reports_unread"] == {why: 1}


def test_the_pages_score_is_red_points_only(tmp_path):
    site = FakeSite()
    site.pages[CAFE]["score"] = "15"  # red and blue together
    assert staged(site, tmp_path)[1]["reports_unread"] == {"the page shows another score": 1}


def test_new_words_are_counted(tmp_path):
    site = FakeSite()
    site.listing[0][1] = "Food Something"
    site.pages[CAFE]["rows"][0] |= {"type": "Surprise visit", "result": "Fine"}
    places, quality = staged(site, tmp_path)
    assert places[CAFE].establishment_type == "other"
    assert places[CAFE].inspections[-1].inspection_type == "other"
    assert quality["unknown_values"] == {
        "permit_type": {"Food Something": 1},
        "inspection_type": {"Surprise visit": 1},
        "result": {"Fine": 1},
    }


def test_every_record_is_kept_once(tmp_path):
    listing, places, _ = pull(FakeSite(), tmp_path)
    ids = [i for i, _ in adapter.raw_records(listing, places)]
    assert len(ids) == len(set(ids)) == 3 + 6
    found, _ = adapter.parse(listing, places)
    assert {r for e in found for i in e.inspections for r in i.record_ids} <= set(ids)
