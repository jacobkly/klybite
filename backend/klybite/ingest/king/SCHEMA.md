# King County: r878-4sxa

Food Establishment Inspection Data from Public Health - Seattle & King County. Checked live on Nov 19, 2026.

| | |
| --- | --- |
| Dataset | [r878-4sxa](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa) |
| API | `https://data.kingcounty.gov/resource/r878-4sxa.json` (SODA) |
| Columns | `https://data.kingcounty.gov/api/views/r878-4sxa/columns.json` |
| License | Public Domain (dataset metadata, `licenseId: PUBLIC_DOMAIN`) |
| Attribution | Public Health - Seattle & King County, linking to the [official ratings search](https://kingcounty.gov/en/dept/dph/health-safety/food-safety/search-restaurant-safety-ratings) |
| robots.txt | `Crawl-delay: 1`. `/resource/` is allowed. OData paths are disallowed and we don't use them |
| Coverage | Jan 4, 2021 to the day before the last refresh |
| Size | 112,173 rows, 75,628 inspections, 12,415 businesses |

Older history (2006 to Nov 2025, with coordinates) lives in the frozen legacy dataset `vbyt-shxd`. See the end of this file and `legacy.py`.

## Shape

**One row per violation.** An inspection with three violations is three rows sharing an `inspection_serial_num`. An inspection with no violations is one row with no violation fields. Never count rows as inspections.

**Business fields are a current snapshot.** `name`, `address`, `city`, `zip_code`, `classification`, `seating_range`, `risk_category`, `grade`, `program_identifier` and `parcel_number` are the same on every row for a `business_id`, including rows from years ago. They describe the place today, not at the time of the inspection. `grade` is today's published placard, with no history.

**The whole dataset is replaced on every refresh.** Every row has the same `:updated_at` (the refresh time), so there is no incremental watermark. Each sync pulls everything (about 3 pages at `$limit=50000`) and diffs by content hash. Socrata `:id` values may not survive a refresh, so nothing keys on them.

**No coordinates and no phone.** Column positions 8 and 9 are hidden in the public view. Places are geocoded from their address.

## Columns

Missing fields are left out of the JSON row, not sent as null.

| Field | Type | Nulls | Notes |
| --- | --- | --- | --- |
| `name` | text | 0 | ALL CAPS, sometimes inverted ("LATONA BY GREENLAKE, THE") |
| `program_identifier` | text | 82% | Sub-program at the business, such as "DELI" or "SAFEWAY STORE #1508". Mostly empty |
| `inspection_date` | calendar_date | 0 | `2026-11-18T00:00:00.000`. A local date, no timezone |
| `classification` | text | 0 | 15 values. `General Food Services` is 78% of rows. Also `Mobile Food Unit`, `Grocery Store`, `School Lunch Program` and others. Both `General Food Services` and `General Food Service` appear |
| `address` | text | 0 | Street line only |
| `city` | text | 5 rows | Mixed case |
| `zip_code` | text | 0 | 5 digits |
| `inspection_type` | text | 0 | See below |
| `inspection_score` | number | 1 row | Total of red and blue points for the inspection, as a string like `"13.00"` |
| `inspection_result` | text | 4 rows | `Satisfactory`, `Unsatisfactory`, `Complete` |
| `inspection_closed_business` | text | 0 | `Yes` or `No`. `Yes` on 219 rows |
| `seating_range` | text | 22% | `0-12`, `13-50`, `51-150`, `151-250`, `> 250` |
| `risk_category` | text | 700 rows | `1`, `2`, `3`. See below |
| `violation_type` | text | 37% | `RED` (critical) or `BLUE` (non critical). Empty when the inspection had no violations |
| `violation_description` | text | 37% | `"2120 - Proper cold holding temperatures; ..."`. The code is the part before ` - ` |
| `violation_points` | number | 0 | RED is 5 to 25. BLUE is 0 to 5. `0` on rows with no violation |
| `grade` | text | 0 | Today's placard. See below |
| `parcel_number` | text | 542 rows | County parcel |
| `business_id` | text | 0 | Stable per business, like `PFE-PR-3126716` |
| `inspection_serial_num` | text | 0 | Unique per inspection, like `PFE-RT-0465692-2025` |

## Values and how Klybite maps them

| `inspection_type` | Rows | Klybite `inspection_type` |
| --- | --- | --- |
| Routine Inspection/Field Review | 106,845 | `routine` |
| Return Inspection | 2,943 | `follow_up` |
| Educational Inspection | 2,385 | `consultation` |

| `risk_category` | Rows | Klybite `risk_level` | Placard window |
| --- | --- | --- | --- |
| 3 (scratch cooking) | 94,262 | `high` | last 4 routine |
| 2 (assembly) | 9,644 | `medium` | last 2 routine |
| 1 (grab and go) | 7,567 | `low` | last 2 routine |
| empty | 700 | `unknown` | not rated by King |

| `grade` | Businesses | Rank |
| --- | --- | --- |
| Excellent | 6,797 | 1 |
| Good | 2,856 | 2 |
| Okay | 892 | 3 |
| Needs To Improve | 50 | 4 |
| Not Rated | 1,742 | none |
| Rating Not Available | 78 | none |

`Not Rated` and `Rating Not Available` are published values too. Klybite stores them exactly as published with no rank, and shows them as "no official rating yet".

`inspection_result` on a Return Inspection is often `Complete` with a score of 0. Educational Inspections are almost always `Complete`.

## Keys

- **Business:** `business_id`.
- **Inspection:** `inspection_serial_num`. Every serial belongs to exactly one business and one date.
- **Violation:** none in the source. Klybite builds a stable key from the serial, the description, the points and an occurrence index for repeats. No exact repeats were found on Nov 19, 2026, but the index keeps it safe.

## Fixtures

`backend/tests/fixtures/king/` holds every row for one real business per case, recorded by `record.py` in that folder:

| File | Business | Why |
| --- | --- | --- |
| `normal.json` | 7-ELEVEN STORE #2360-14360A | Risk 3, Good, red violations across 8 inspections |
| `zero_violation.json` | OLD FIFTH AVE LLC | Risk 3, Excellent, mostly clean inspections |
| `closure.json` | SCOOTER'S BURGERS | Closed by Public Health on Oct 27, 2026, now Needs To Improve |
| `return_inspection.json` | ZOUAVE RESTAURANT | Three return inspections, one with violations |
| `mobile_food_unit.json` | MEDITERRANEAN MIX | Food truck, risk 2 |
| `null_risk.json` | WIRED CHICK'S ESPRESSO | No risk category, yet published as Excellent |
| `columns.json` | | The schema, for the drift test |
| `legacy.json` | the same six | Every legacy row for those businesses, 2006 to 2025 |
| `legacy_columns.json` | | The legacy schema |

## Drift check

`klybite.ingest.socrata.diff_columns` compares `columns.json` with `EXPECTED_COLUMNS` in `klybite/ingest/king/__init__.py`. A missing or retyped column stops the run. A new column is logged. `tests/test_king_schema.py` runs it against the fixture always, and against the live API with `KLYBITE_LIVE=1`.

# King County legacy: vbyt-shxd

Recorded Nov 19, 2026: 278,425 rows, 2006-01-02 to 2025-11-26. Frozen since December 2025.

## Differences from r878-4sxa

| Field | Legacy | Current |
| --- | --- | --- |
| `business_id` | `PR0089260` | `PFE-PR-3147569` |
| `inspection_serial_num` | `DA1471233` | `PFE-DA1471233`, for visits in both |
| `inspection_closed_business` | checkbox (true or false) | `Yes` or `No` text |
| `grade` | number 1 to 4, not the placard | the placard |
| `description` | `Seating 13-50 - Risk Category III` | split into `seating_range` and `risk_category` |
| `violation_record_id` | the county's own id, like `IV0539539` | none |
| also | `phone`, `latitude`, `longitude`, `location_point`, `inspection_business_name` | `classification`, `parcel_number` |

Socrata leaves null fields out of a row, so a row with no violation has no `violation_record_id` key at all.

## Values

- `inspection_type`: `Routine Inspection/Field Review` 231,882, `Consultation/Education - Field` 39,087, `Return Inspection` 7,037, and 419 junk rows with no type, date or serial. The junk rows are dropped.
- `inspection_result` before 2021 adds `Incomplete`, `Not Accessible`, `Not Applicable`, `Baseline Data`, `Not Ready For Inspection` and a handful of rarer ones. All neutral, except `In Compliance` (pass) and `Not In Compliance` (fail).
- Violation text from 2006 to 2008 (13,099 rows) has no code prefix, so `native_code` is empty. From 2009 on it uses the same 4-digit Washington codes as the current dataset.

## Keys

- **Violation:** `serial:violation_record_id`, or `serial:none` for a row with no violation, with a counter for repeats.
- **Place:** linked through shared serials (11,087 of 12,455 businesses), then by exact name, street address and ZIP code. The rest are skipped.
