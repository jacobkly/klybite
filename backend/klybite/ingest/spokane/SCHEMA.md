# Spokane County

Food inspection violations from the Spokane Regional Health District. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| Source | [The yearly report](https://assets.srhd.org/assets/media/documents/FoodReportWebsite.pdf), one PDF |
| License | None stated. So there's no bulk export of this county |
| Terms | No rule about automated requests or reuse on the site |
| robots.txt | Allows the file, and asks for 3 seconds between requests |
| Coverage | 12/31/2024 to 1/15/2026, printed on 1/21/2026. A new list seems to come once a year |
| Size | 253 pages, 1.3 MB, 3,291 inspections, 4,055 violations |

One request, once a month. `small.py` and `run_small` do everything but read the file, and `pdf.py` gets the lines out of it. Reading takes about a minute.

## The report

The first page starts with a letterhead: the title "Food Inspection Violations" and the dates the list covers. After that every line is one of these. The position is the left edge in points.

| Line | Position | Example |
| --- | --- | --- |
| Column titles, on top of every page | 72 | `Facility Address` |
| Place | 71, its address at 311 | `Made Up Cafe 123 W Main AVE` |
| Inspection | 71 | `Inspection Date: 07/14/2025 ROUTINE INSPECTION` |
| Label | 76 | `Violations` |
| Violation | 80 | `31 Food properly labeled; proper date marking` |
| Bottom of every page | 424 | `Report Date: 1/21/2026` |

Nothing in the text says where a name ends and its address starts, so the split comes from the position. If the address column moves, the pull fails. An inspection with no violations under it was clean. The report cuts long violation texts off at about 100 characters, and we show them as printed.

There's no city, ZIP code, inspection ID, place ID, permit type, risk level, result, score, closure or rating.

## Points

None are published, so Klybite adds up the red points from the state form. `score`, `red_points` and `blue_points` stay empty, because those are for the county's own numbers. Ours go in `red_points_low` and `red_points_high`.

Item 17 (hot holding) is 25 or 5 points and item 21 (cold holding) is 10 or 5, and the report doesn't say which. So those inspections have two different totals, and their violations have no points. 393 inspections do. See the [methodology](../../../../documentation/methodology.md#red-points-where-a-county-publishes-none) for what that means for the letter.

## Values and how Klybite maps them

| Inspection type | Klybite `inspection_type` |
| --- | --- |
| ROUTINE INSPECTION | `routine` |
| 1ST, 2ND and 3RD RE-INSPECTION, FOLLOW-UP INSPECTION | `follow_up` |
| PRE OPERATIONAL | `pre_opening` |
| EDUCATIONAL VISIT | `consultation` |
| SITE VISIT | `other` |

An unlisted type still loads as `other` and shows up under `unknown_values` in the run's quality notes. So does a line that fits nothing, and too many of those fail the pull.

A name with "food truck", "food trailer" or "ice cream truck" in it makes a place a food truck. The street of those is left out, since it's often somebody's home.

## Keys

- **Place:** the name, house number and street, built by `places.py`. 2,047 headings make 1,997 places. The rest are places with two permits, or typed two ways. The name and address shown are the ones from the newest inspection.
- **Inspection:** the place and the day. A second one that day ends in `|2`, with a routine one always first. Two that are the same in every way count once. There are 9 of those, all clean visits to a place with two permits.
- **Violation:** the item number, `06`, and `06-2` if it's listed twice.

A typo in a name makes a second place. We know of two.

## Tests

`tests/test_spokane.py` and `tests/test_spokane_db.py` draw their own small report with made-up places.
