"""Yakima County's report: reading its answers, place names, points and violations.

Every place, address and comment here is made up."""

import json
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest

from klybite.ingest.thurston.matches import Matches
from klybite.ingest.thurston.matches import read as read_matches
from klybite.ingest.yakima import API_URL, MATCHES, REPORT_KEY, adapter
from klybite.ingest.yakima.client import COLUMNS, ReportChanged, YakimaClient, read_page
from klybite.ingest.yakima.place import read

TODAY = date(2026, 12, 28)
FIELDS = list(COLUMNS.values())
ROUTINE, FOLLOW_UP = "Routine Inspection", "Follow Up Inspection"


def row(
    name="Made Up Cafe",
    comments="No violations observed",
    day="2026-11-20",
    kind=ROUTINE,
    result="Passed",
    address="1 N MAIN ST, YAKIMA, WA 98901",
    city="YAKIMA",
):
    values = (name, day, kind, result, comments, address, city)
    return dict(zip(FIELDS, values, strict=True))


def fillers(n=520):
    return [row(f"Filler {i}", address=f"{i} S FILLER AVE, YAKIMA, WA 98902") for i in range(n)]


def parse(*rows, matches=None, as_of=TODAY):
    return adapter.parse([*rows, *fillers()], as_of, matches or Matches())


def place(pull, name="Made Up Cafe"):
    return next(e for e in pull.staged if e.name == name)


def visit(comments, **kw):
    return place(parse(row(comments=comments, **kw))).inspections[0]


# The report's own way of packing a table


def pack(rows, above=None, token=None):
    """Rows as the report sends them: only what changed, and names as numbers into a list."""
    names = sorted({r["name"] for r in rows if r["name"]})
    last = [above[f] for f in FIELDS] if above else None
    dm0 = []
    for r in rows:
        cells, repeat, empty = [], 0, 0
        values = [r[f] for f in FIELDS]
        for i, (f, v) in enumerate(zip(FIELDS, values, strict=True)):
            if last and v == last[i]:
                repeat |= 1 << i
            elif v is None:
                empty |= 1 << i
            elif f == "name":
                cells.append(names.index(v))
            elif f == "date":
                cells.append(int(datetime.fromisoformat(v).replace(tzinfo=UTC).timestamp() * 1000))
            else:
                cells.append(v)
        packed = {"C": cells} | ({"R": repeat} if repeat else {}) | ({"Ø": empty} if empty else {})
        if not dm0:
            packed["S"] = [
                {"N": f"G{i}"} | ({"DN": "D0"} if f == "name" else {}) for i, f in enumerate(FIELDS)
            ]
        dm0.append(packed)
        last = values
    table = {"PH": [{"DM0": dm0}], "ValueDicts": {"D0": names}}
    table |= {"RT": token} if token else {"IC": True}
    select = [{"Value": f"G{i}"} for i in range(len(FIELDS))]
    data = {"descriptor": {"Select": select}, "dsr": {"DS": [table]}}
    return {"results": [{"result": {"data": data}}]}


def layout(columns=tuple(COLUMNS), tables=1):
    query = {
        "Commands": [
            {
                "SemanticQueryDataShapeCommand": {
                    "Query": {"Select": [{"Column": {"Property": c}} for c in columns]},
                    "Binding": {"DataReduction": {"Primary": {"Window": {"Count": 500}}}},
                }
            }
        ]
    }
    visual = {
        "config": json.dumps({"singleVisual": {"visualType": "tableEx"}}),
        "query": json.dumps(query),
    }
    slicer = {"config": json.dumps({"singleVisual": {"visualType": "slicer"}})}
    return {
        "models": [{"id": 7, "dbName": "made-up"}],
        "exploration": {
            "report": {"objectId": "made-up"},
            "sections": [{"visualContainers": [slicer] + [visual] * tables}],
        },
    }


class FakeReport:
    """The report's two addresses. Each page starts with the last row of the one before."""

    def __init__(self, rows=(), page=500, status=200, layout=None):
        self.rows, self.page, self.status = list(rows), page, status
        self.layout = layout or globals()["layout"]()
        self.calls = []
        self.client = YakimaClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)), sleep=lambda s: None
        )

    def handle(self, request):
        self.calls.append(request)
        if self.status != 200:
            return httpx.Response(self.status)
        if request.method == "GET":
            return httpx.Response(200, json=self.layout)
        command = json.loads(request.content)["queries"][0]["Query"]["Commands"][0]
        window = command["SemanticQueryDataShapeCommand"]["Binding"]["DataReduction"]["Primary"][
            "Window"
        ]
        start = int(window.get("RestartTokens", [["0"]])[0][0])
        end = start + self.page
        more = end < len(self.rows)
        token = [[str(end - 1)]] if more else None
        return httpx.Response(200, json=pack(self.rows[start:end], token=token))


def test_the_table_comes_back_whole_across_pages():
    rows = [
        row("A Cafe"),
        row("A Cafe", "5/5 - 14. Made up", day="2026-10-02"),
        row("B Cafe", None, address=None),
        row("B Cafe", None, address=None, result="Failed"),
        row("C Cafe"),
    ]
    site = FakeReport(rows, page=3)
    assert site.client.rows() == rows
    assert [r.method for r in site.calls] == ["GET", "POST", "POST"]
    assert str(site.calls[0].url).startswith(f"{API_URL}/{REPORT_KEY}/modelsAndExploration")
    assert str(site.calls[1].url).startswith(f"{API_URL}/querydata")


@pytest.mark.parametrize(
    "changed",
    [
        layout(columns=[*COLUMNS][:-1]),
        layout(columns=[*COLUMNS, "PHONE"]),
        layout(tables=0),
        layout(tables=2),
        {"models": []},
    ],
)
def test_a_layout_we_do_not_know_stops_the_pull(changed):
    site = FakeReport([row()], layout=changed)
    with pytest.raises(ReportChanged):
        site.client.rows()
    assert len(site.calls) == 1


def test_an_answer_that_does_not_fit_stops_the_pull():
    def broken(change):
        answer = pack([row(), row("Other Cafe")])
        change(answer["results"][0]["result"]["data"]["dsr"]["DS"][0])
        return answer

    with pytest.raises(ReportChanged):  # a cell too many
        read_page(broken(lambda t: t["PH"][0]["DM0"][1]["C"].append("x")), FIELDS)
    with pytest.raises(ReportChanged):  # not the end, and no way to go on
        read_page(broken(lambda t: t.pop("IC")), FIELDS)
    with pytest.raises(ReportChanged, match="more than"):
        FakeReport([row(f"Cafe {i}") for i in range(90)], page=2).client.rows()


@pytest.mark.parametrize(
    "name, address, city, key, line, locality, postal",
    [
        ("The Made Up Cafe LLC", "1218 6TH ST S, YAKIMA, WA 98901", "YAKIMA",
         "made up cafe|1218|6th||", "1218 6TH ST S", "Yakima", "98901"),
        ("Made Up Cafe", "1218 S. Sixth Street, #4", "UNION GAP",
         "made up cafe|1218|6th||", "1218 S. Sixth Street, #4", "Union Gap", None),
        # The address knows its city better than the city column
        ("Made Up Cafe", "10 E MADE UP AVE - SELAH", "YAKIMA",
         "made up cafe|10|madeup||", "10 E MADE UP AVE", "Selah", None),
        ("Made Up Cafe", "10 E MADE UP AVE, ZILAH, WASHINGTON 98953", None,
         "made up cafe|10|madeup||", "10 E MADE UP AVE", "Zillah", "98953"),
        # A ZIP code from somewhere else is a typo
        ("Made Up Cafe", "10 E MADE UP AVE, YAKIMA, WA 9890", None,
         "made up cafe|10|madeup||", "10 E MADE UP AVE", "Yakima", None),
        ("Made Up Cafe", "401 W. MADE UP BLVD W, YAKIMA, WA 98902", None,
         "made up cafe|401|madeup||", "401 W MADE UP BLVD", "Yakima", "98902"),
        ("Made Up Cafe", None, None, "made up cafe||||", None, None, None),
    ],
)  # fmt: skip
def test_places(name, address, city, key, line, locality, postal):
    p = read(name, address, city)
    assert (p.key, p.address_line1, p.locality, p.postal_code) == (key, line, locality, postal)


def test_a_row_without_a_name_is_no_place():
    assert read(None, "1 MAIN ST", "YAKIMA") is None and read(" . ", "1 MAIN ST", None) is None


@pytest.mark.parametrize(
    "comment, red, blue, found",
    [
        # Red points, then all points
        ("25/30 - 16. Improper cooling. 42. Surfaces not cleaned", 25, 5, {"16": 25, "42": 5}),
        ("Reinspection failed. 10/10 #9 - Made up", 10, 0, {"09": 10}),
        ("5/5: 14 Permit not posted", 5, 0, {"14": 5}),
        # Typed as red/blue, or total/red. Only the items can tell
        ("15/3 - 13. Made up. 35. Made up", 15, 3, {"13": 15, "35": 3}),
        ("8/5 - 14. Made up. 35. Made up", 5, 3, {"14": 5, "35": 3}),
        # The items don't explain the numbers, so those stay and the items get no points
        ("25/30 - 16. Improper cooling", 25, 5, {"16": None}),
        # A typo nothing explains
        ("30/3 - 16. Improper cooling", None, None, {"16": None}),
        ("16. Improper cooling", None, None, {"16": None}),
        ("All previous violations corrected", None, None, {}),
        (None, None, None, {}),
        # Clean, and what was fixed since last time isn't a violation today
        ("No violations observed.", 0, 0, {}),
        ("0/0 6. Corrected", 0, 0, {}),
        ("No violations observed. 14. Permit not posted", None, None, {"14": None}),
        # Item 21 is 10 or 5 points, and the total says which
        ("5/5 - 21. Made up", 5, 0, {"21": 5}),
        ("10/10 - 21. Made up", 10, 0, {"21": 10}),
    ],
)
def test_points(comment, red, blue, found):
    v = visit(comment)
    assert (v.red_points, v.blue_points) == (red, blue)
    assert v.score == (None if red is None else red + blue)
    assert {x.native_code: x.points for x in v.violations} == {
        k: None if p is None else Decimal(p) for k, p in found.items()
    }


def test_numbers_inside_the_text_are_not_items():
    v = visit(
        "25/25 - 16. Rice at 48 F, 41F or below, within 24 hours, 3/4 full, $20 fine, "
        "level 2 Permit, call 5095550100"
    )
    assert [x.native_code for x in v.violations] == ["16"]
    assert v.violations[0].original_text.startswith("Rice at 48 F")


def test_the_same_item_twice_gets_its_own_id():
    v = visit("20/20 - 21. One. 21. Two")
    assert [x.source_violation_id for x in v.violations] == ["21", "21-2"]
    assert [x.points for x in v.violations] == [10, 10]
    assert {x.severity for x in v.violations} == {"critical"}


def test_types_and_results():
    v = visit("5/5 - 14. Made up", kind="Follow-Up", result="Re-inspection Required")
    assert (v.inspection_type, v.native_inspection_type) == ("follow_up", "Follow-Up")
    assert (v.result_normalized, v.native_result) == ("conditional", "Re-inspection Required")
    assert v.closed_business is None
    pull = parse(row(kind="Made Up Visit", result="Made up"))
    v = place(pull).inspections[0]
    assert (v.inspection_type, v.result_normalized) == ("other", "unknown")
    assert pull.quality.unknown == {
        "inspection_type": Counter({"Made Up Visit": 1}),
        "result": Counter({"Made up": 1}),
    }


def test_rows_we_leave_out():
    pull = parse(
        row(),
        row(),
        row(None),
        row(day=None),
        row(day="2027-01-05"),
        row("Made Up Hotel", "2114 - Chlorine levels low"),
    )
    assert len(place(pull).inspections) == 1
    assert "Made Up Hotel" not in {e.name for e in pull.staged}
    assert pull.quality.skipped == {
        "repeated": 1, "no name": 1, "no usable date": 2, "a pool": 1
    }  # fmt: skip
    assert pull.quality.unreadable == 3


def test_two_on_one_day_keep_their_ids_in_any_order():
    rows = [row(kind=FOLLOW_UP, comments="All corrected"), row(comments="5/5 - 14. Made up")]
    one, two = place(parse(*rows)), place(parse(*reversed(rows)))
    assert one == two
    assert [(i.source_inspection_id, i.inspection_type) for i in one.inspections] == [
        ("made up cafe|1|main|||2026-11-20", "routine"),
        ("made up cafe|1|main|||2026-11-20|2", "follow_up"),
    ]


@pytest.mark.parametrize(
    "name, kind",
    [
        ("Made Up Cafe", "Mobile Inspection"),
        ("MADE UP TACOS (MOBILE)", ROUTINE),
        ("Made Up Food Truck", ROUTINE),
        ("LONCHERAS MADE UP 8 C12345W", ROUTINE),
    ],
)
def test_a_truck_loses_its_street(name, kind):
    e = place(parse(row(name, kind=kind)), name)
    assert e.establishment_type == "food_truck"
    assert (e.address_line1, e.postal_code, e.locality) == (None, None, "Yakima")
    assert place(parse(row())).address_line1 == "1 N MAIN ST"


def test_a_table_that_looks_wrong_is_refused():
    with pytest.raises(ReportChanged, match="only 100"):
        adapter.parse(fillers(100), TODAY, Matches())
    with pytest.raises(ReportChanged, match="can't be read"):
        parse(*[row(None)] * 60)
    with pytest.raises(ReportChanged, match="newest"):
        parse(as_of=TODAY + timedelta(days=100))


def test_the_answers_file_reads_and_joins():
    m = read_matches(MATCHES)
    assert m.same and m.different
    old, keep = "red robin gourmet burgers and brews|2702|nobhill||", "red robin|2702|nobhill||"
    assert m.key(old) == keep
    street = "2702 W NOB HILL BLVD, YAKIMA"
    pull = parse(
        row("Red Robin", address=street),
        row("Red Robin Gourmet Burgers and Brews", address=street, day="2026-10-01"),
        matches=m,
    )
    assert len(place(pull, "Red Robin").inspections) == 2 and old not in pull.keys
