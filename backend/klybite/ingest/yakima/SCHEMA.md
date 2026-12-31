# Yakima County

Food inspections from the Yakima Health District, shown on the county's site. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| County page | [yakimacounty.us, food inspections](https://www.yakimacounty.us/333/Food-Inspections) |
| Source | A public Power BI report on that page, with one table |
| License | None stated. The county's site says all rights reserved. So there's no bulk export of this county |
| Terms | Unclear, see [data sources](../../../../documentation/data-sources.md#yakima-county-washington). A maintainer decided on Dec 31, 2026 to use it |
| robots.txt | yakimacounty.us allows the page. The report's host has none (404) |
| Coverage | Sep 2, 2025 to Nov 30, 2026. The county says it adds results once a month |
| Size | 1,239 rows, about 900 places |

## Requests

| Request | What it gives |
| --- | --- |
| `GET /{key}/modelsAndExploration` | The report's layout, with the query its table uses |
| `POST /querydata` | 500 rows of the table. The answer has a token for the next page |

Four requests in all, 2 seconds apart, once a week. The key is part of the public link on the county's page. Microsoft doesn't document these addresses, so they can change without notice. Anything in another shape fails the pull and nothing of it is stored.

An answer only holds what changed from the row above it. `read_page` in `client.py` explains the marks.

## Columns

| Column | Notes |
| --- | --- |
| `FACILITY NAME` | Typed by hand |
| `ADDR FULL LINE#` | One line, with or without the city, state and ZIP code. The side of town is often said twice, "1106 W NOB HILL BLVD W", and we drop the second one |
| `SITE CITY` | Used only when the address has no city, since it's sometimes wrong |
| `INSPECTION DATE` | |
| `INSPECTION TYPE` | See below |
| `INSPECTION RESULTS` | See below |
| `COMMENTS` | Points and violations in one text, typed by hand |

There's no ID, coordinates, risk level, kind of place or field for closures.

## Points

A comment looks like `25/30 - 16. Improper cooling. 42. Food Contact Surfaces not cleaned`. The first number is the red points and the second is all points. On the state form, the violations add up to both numbers in all but 50 of the 1,105 rows that have points.

- **No numbers:** no points, unless the comment starts with "No violations observed" and lists none. That's 0.
- **The other order:** a few are typed as red/blue (`15/0`) or total/red (`7/5`). We read those only when the items on the state form add up to it exactly.
- **A first number that's bigger, and nothing adds up:** a typo, so no points.
- **Points for each violation** come from the state form, only when the items explain both numbers. Otherwise the published numbers stay and the row counts in `points_unexplained`.

A closure is only ever mentioned in a comment, like "Closed - No Hot Running Water". We don't read closures from free text.

## Values and how Klybite maps them

| `INSPECTION TYPE` | Klybite `inspection_type` |
| --- | --- |
| Routine, Catering Routine | `routine` |
| Follow Up, Compliance | `follow_up` |
| Food-Borne | `complaint` |
| 8-Week, Mobile, Commissary, Other | `other` |

| `INSPECTION RESULTS` | Klybite `result_normalized` |
| --- | --- |
| Passed | `pass` |
| Failed | `fail` |
| Compliance Required, Re-inspection Required, Photo Verification Required | `conditional` |
| Complete | `unknown` |

Most types end in "Inspection", like "Routine Inspection". An unlisted value still loads, as `other` or `unknown`, and shows up under `unknown_values` in the run's quality notes.

Trucks have no field of their own. A place is a `food_truck` when it had a Mobile inspection or its name says so. Its street and ZIP code are left out, since that's often somebody's home.

Two rows are about a hotel's pool and are left out.

## Keys

- **Place:** name, house number and street, `red robin|2702|nobhill||`. See `place.py`. The five parts are the same as Thurston's, so `matches.toml` works the same way.
- **Inspection:** the place and the day. A second one that day ends in `|2`, with a routine one always first.
- **Violation:** the item number, `16`, and `16-2` if it's listed twice.

## Tests

`tests/test_yakima.py` and `tests/test_yakima_db.py` make up their own places and answers.
