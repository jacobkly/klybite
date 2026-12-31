# Mason County

Food inspections from Mason County Public Health and Human Services. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| County page | [masoncountywa.gov, food safety inspections](https://masoncountywa.gov/departments/public_health/environmental_health/food_safety/food_safety_inspections.php) |
| Portal | `mason.inspect2go33.com/Public` (Inspect2GO). A search, the inspections of each place (JSON), and a PDF report for each inspection |
| License | None stated. So there's no bulk export of this county |
| Terms | None found |
| Attribution | Mason County Public Health and Human Services, linking to the county page |
| robots.txt | None on the portal or on masoncountywa.gov (404). The adapter waits 2 seconds between requests, meant for one pull a week |
| Coverage | Inspections since about August 2024 |
| Size | 319 places (279 with an annual permit, 40 mobile) and 880 inspections |

## Requests

The portal keeps three lists with their own numbering: `1` annual permits, `2` mobile units, `3` temporary events. We leave the third one out.

| Request | What it gives |
| --- | --- |
| `POST /AutoComplete` with `prefix` and `Form` | One row per inspection for every place whose name starts with the prefix. We ask once for each of a-z and 0-9, on both lists |
| `GET /GetAllInspection?Estid=&formid=` | The inspections of one place |
| `GET /GeneratePermitCertificatepdf?id=` | The report of an annual place. Mobile units use `GeneratePermitCertificatepdfM` |

A place whose name starts with anything other than a letter or a digit wouldn't be found.

The number of rows in the search is the number of inspections, so a new inspection shows right away. A pull fetches those places and a quarter of the rest. Each place is saved as it arrives, so a stopped run picks up where it left off. An answer in another shape, or 5 unusable reports in a row, fails the pull.

## People

The portal's answers carry names, phone numbers, emails, mailing addresses and signatures of owners, managers and inspectors, plus free-text comments. **None of it is kept.** `VISIT` and `PLACE` in `client.py` list the only fields that leave that file. Reports are read in memory and never saved, and the second page, with the notes and signatures, is never looked at.

## Fields

| Field | Notes |
| --- | --- |
| `id` | The inspection |
| `inspectionDate` | |
| `purposeofInspection` | A number, see below |
| `establishmentType` | Kept as `native_type` |
| `riskCategory` | `High`, `Moderate` or `Low` |
| `totalPoint` | Text. Higher is worse |
| `isDeleted` | Deleted inspections, and places whose newest record is deleted, are left out. The places are counted in `deleted` |
| `estName`, `estAddress`, `estCity`, `estZipCode`, `permit` | The place. A mobile unit's street and ZIP code are left out, since that's often somebody's home |

From the first page of the report: `Total Points`, `Red Points`, `Blue Points`, and the 50 items of the state form with their answer (`IN`, `OUT`, `NA`, `NO`), marks (`CDI`, `R`), title and points.

## Not in the source

- **Pass or fail, and closures.** `result_normalized` is always `unknown`.
- **A rating of the county's own.**
- **Coordinates.** Places are geocoded with the Census.

## Points

An inspection with 0 points has no violations, so its report isn't fetched. For the rest, the marked items have to **add up to both the red and the blue total** on the report, and the report's total has to match the portal's. If not, the score still shows, and the red and blue points stay empty.

- Small problems fixed on the spot are often marked `CDI` and not `OUT`. We try every marked item first, then only the `OUT` ones.
- The county's form has printed other points than the state's on items 8, 23, 24 and 25 at different times. The points printed on the report count.
- Items with two possible values can be blank on the form. The totals tell us which one it was.

Some reports from 2024 don't add up. The form left items 17 and 21 out of its own red total back then, while the overall total counted them. We leave those points empty and count them in `points_unexplained`. They're older than the 24 months a rating looks at.

## Values and how Klybite maps them

| `purposeofInspection` | County's name | Klybite `inspection_type` |
| --- | --- | --- |
| `1` | Routine | `routine` |
| `2` | Reinspection | `follow_up` |
| `3` | Preoperational | `pre_opening` |
| `4` | Illness Investigation | `complaint` |
| `5` | Temporary | `other` |
| `6` | Complaint | `complaint` |
| `7` | Other | `other` |

`Moderate` risk is `medium`. An unlisted value still loads, as `other` or `unknown`, and shows up under `unknown_values` in the run's quality notes.

## Keys

The lists number their places and inspections separately, so every key starts with the list.

- **Place:** `1-133`.
- **Inspection:** `1-303`.
- **Violation:** the inspection and the item, `1-303:17`.

## Tests

`tests/test_mason.py` draws its own reports and `tests/test_mason_db.py` covers the full run. Real reports name people, so none are in the repo.
