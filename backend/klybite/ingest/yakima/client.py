"""The county's public Power BI report. Microsoft doesn't document these addresses, so this
asks for what the report's own page asks for: its layout, then the table a page at a time."""

from __future__ import annotations

import copy
import json
from datetime import UTC, datetime

import httpx

from klybite.ingest.polite import PoliteClient
from klybite.ingest.yakima import API_URL, REPORT_KEY

DELAY = 2.0  # seconds between requests
MAX_PAGES = 40  # 500 rows each. The table had 3 pages in December 2026
COLUMNS = {
    "FACILITY NAME": "name",
    "INSPECTION DATE": "date",
    "INSPECTION TYPE": "type",
    "INSPECTION RESULTS": "result",
    "COMMENTS": "comments",
    "ADDR FULL LINE#": "address",
    "SITE CITY": "city",
}


class ReportChanged(ValueError):
    """The report isn't in a shape we know, so nothing of it is used."""


class YakimaClient(PoliteClient):
    def __init__(self, *, client: httpx.Client | None = None, delay: float = DELAY, **kw):
        headers = {"X-PowerBI-ResourceKey": REPORT_KEY}
        super().__init__(client=client, delay=delay, headers=headers, **kw)

    def rows(self) -> list[dict[str, str | None]]:
        """Every row of the table, with our short column names."""
        layout = self.get_json(
            f"{API_URL}/{REPORT_KEY}/modelsAndExploration", {"preferReadOnlySession": "true"}
        )
        try:
            model, report = layout["models"][0], layout["exploration"]["report"]["objectId"]
            query = _table_query(layout["exploration"])
            fields = _fields(query)
        except (KeyError, IndexError, TypeError) as e:
            raise ReportChanged(f"the layout has another shape: {e!r}") from e

        out: list[dict[str, str | None]] = []
        for _ in range(MAX_PAGES):
            body = {
                "version": "1.0.0",
                "queries": [
                    {
                        "Query": query,
                        "QueryId": "",
                        "ApplicationContext": {
                            "DatasetId": model["dbName"],
                            "Sources": [{"ReportId": report, "VisualId": ""}],
                        },
                    }
                ],
                "cancelQueries": [],
                "modelId": model["id"],
            }
            answer = self.post_json(f"{API_URL}/querydata", body, {"synchronous": "true"})
            try:
                page, token = read_page(answer, fields)
            except (KeyError, IndexError, TypeError, StopIteration) as e:
                raise ReportChanged(f"the table has another shape: {e!r}") from e
            # A page starts with the last row of the one before it
            out += page[1:] if out and page and page[0] == out[-1] else page
            if token is None:
                return out
            query = _next(query, token)
        raise ReportChanged(f"the table has more than {MAX_PAGES} pages")


def _table_query(exploration: dict) -> dict:
    """The query of the one table with our columns, as the report itself sends it."""
    found = []
    for section in exploration["sections"]:
        for visual in section["visualContainers"]:
            config = json.loads(visual.get("config") or "{}")
            if config.get("singleVisual", {}).get("visualType") == "tableEx" and visual.get(
                "query"
            ):
                query = json.loads(visual["query"])
                if set(_columns(query)) == set(COLUMNS):
                    found.append(query)
    if len(found) != 1:
        raise ReportChanged(f"{len(found)} tables have the columns we know")
    return found[0]


def _columns(query: dict) -> list[str]:
    """The names of the table's columns, in the order it asks for them."""
    select = query["Commands"][0]["SemanticQueryDataShapeCommand"]["Query"]["Select"]
    return [s.get("Column", {}).get("Property", "") for s in select]


def _fields(query: dict) -> list[str]:
    return [COLUMNS[c] for c in _columns(query)]


def _next(query: dict, token: list) -> dict:
    query = copy.deepcopy(query)
    binding = query["Commands"][0]["SemanticQueryDataShapeCommand"]["Binding"]
    binding["DataReduction"]["Primary"]["Window"]["RestartTokens"] = token
    return query


def read_page(answer: dict, fields: list[str]) -> tuple[list[dict[str, str | None]], list | None]:
    """The rows of one answer, and the token for the next page. No token on the last one.

    A row only has what changed. `R` marks the cells that repeat from the row above, `Ø` the
    empty ones, and text can be a number that points into a list.
    """
    data = answer["results"][0]["result"]["data"]
    names = {s["Value"]: f for s, f in zip(data["descriptor"]["Select"], fields, strict=True)}
    table = data["dsr"]["DS"][0]
    lists = table.get("ValueDicts", {})
    schema: list[dict] = []  # sent with the first row only
    above: list = [None] * len(fields)
    rows = []
    for r in table["PH"][0]["DM0"]:
        schema = r.get("S", schema)
        cells = iter(r.get("C", []))
        row = []
        for i, column in enumerate(schema):
            if r.get("R", 0) >> i & 1:
                row.append(above[i])
            elif r.get("Ø", 0) >> i & 1:
                row.append(None)
            else:
                value = next(cells)
                if "DN" in column and isinstance(value, int):
                    value = lists[column["DN"]][value]
                elif names[column["N"]] == "date":
                    value = datetime.fromtimestamp(value / 1000, UTC).date().isoformat()
                row.append(value)
        if len(row) != len(fields) or next(cells, None) is not None:
            raise ReportChanged("a row has the wrong number of cells")
        above = row
        rows.append({names[c["N"]]: v for c, v in zip(schema, row, strict=True)})
    if table.get("IC"):
        return rows, None
    if not table.get("RT"):
        raise ReportChanged("the table stops early with no next page")
    return rows, table["RT"]
