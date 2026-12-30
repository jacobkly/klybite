# Kitsap County

Food safety scores and inspections from the Kitsap Public Health District. Checked live on Dec 29, 2026.

| | |
| --- | --- |
| About the ratings | [kitsappublichealth.org/foodsigns](https://www.kitsappublichealth.org/foodsigns) |
| List of places | The map layer `VW_GIS_OPEN_FOOD_ESTABLISHMENTS`, one request (JSON) |
| Inspections | `FoodScoreRecords.aspx?EstID=` on `secure.kitsappublichealth.org`, one page per place (HTML) |
| License | None stated. So there's no bulk export of this county |
| Terms | None found |
| Attribution | Kitsap Public Health District, linking to the page about the ratings |
| robots.txt | `www.` allows everything and `secure.` has none (404). `applications.kitsappublichealth.org` disallows everything, so we never read it. The adapter waits 2 seconds between requests, meant for one pull a week |
| Coverage | Places that are open now, and about 3 years of inspections |
| Size | 1,322 places |

## Requests

**The list** holds every open place in one response. The server returns 2,000 rows at most, and the pull fails if the list no longer fits.

**The history page** is a table with one row per inspection. A page with no table, other columns or a row of another shape fails the pull, so a new layout can't load as "no inspections".

Now and then the site shows "We are currently upgrading the system. Please try again tomorrow." for one place while the others work (`KC2432` on Dec 29, 2026). Then we use the copy we saved before, or leave the place out until the next pull. `places_failed` counts them. Five in a row stop the pull.

A first load is about 1,322 pages, 45 minutes. Each place is saved as it arrives, so a stopped run picks up where it left off. Later pulls fetch the places whose score or rating changed, plus a quarter of the rest. A new inspection that leaves the score the same doesn't show in the list, so it can take about a month to show up.

## Fields

Place (from the list):

| Field | Notes |
| --- | --- |
| `EstID` | Like `KC2417`, padded with spaces |
| `EstName` | ALL CAPS. One row is the county's own test (`DON'T DELETE THIS TEST`) and is skipped |
| `Street`, `City`, `Zipcode` | A few ZIP codes are blank or ZIP+4. `Address2` is always empty |
| `Type` | Permit type, see below |
| `LastScore` | From the newest scored inspection |
| `SafetyCategory` | `BEST`, `GREAT`, `OKAY`, `NEEDS IMPROVEMENT` or `NEW`. The county's rating, based on the average score of the last two years. Stored as published |
| Point | Not used. Places are geocoded with the Census |

Permits with no fixed place use the health district's own address, `345 6TH ST`. We leave their address, city and ZIP code out. The county's map hides the address of mobile units and caterers with a commissary, so we leave out their street too.

Inspection (a row on the history page):

| Column | Notes |
| --- | --- |
| Inspection date | `12/01/2026` |
| Score | Out of 100, higher is better. `N/A` or blank when the visit wasn't scored |
| Description | The type of inspection, then the violations. Red text is critical and blue is minor |
| Report | A PDF. Not fetched. It was called "View Report" until Dec 29, 2026, and both names work |

## Not in the source

- **A risk level.** Every place is `unknown`.
- **Pass or fail.** `result_normalized` is `closed` or `unknown`.
- **Item numbers and points.** Worked out, see the next section.
- **An ID for the inspection.** See Keys.

## Points

The county writes each violation in its own short wording. `WORDING` in `adapter.py` matches each one to the item it stands for on the state form, which sets the severity and points. Four points on the form take one off the score, so 93.75 is 25 points.

The points only count when they **add up to the published score**. If they don't, or a wording is new, the points and the red and blue totals are left empty and the inspection is counted in `points_unexplained`. In a sample of 32 places, all 108 scored inspections added up.

Hot holding has two wordings, one for each of its point values. Cold holding has one wording for both, and the score tells us which.

## Closures

`ESTABLISHMENT CLOSURE: closed during inspection.` sets `closed_business`. Everything in that row is red, so the severity comes from the state form there. Any other wording with "closure" in it leaves `closed_business` empty and shows up in `unknown_values`.

## Values and how Klybite maps them

| Description starts with | Klybite `inspection_type` |
| --- | --- |
| `ROUTINE INSPECTION.` | `routine` |
| `FOLLOWUP INSPECTION.`, `PROBATION INSPECTION.` | `follow_up` |
| `COMPLAINT INSPECTION.` | `complaint` |
| `PRE-OP INSPECTION.` | `pre_opening` |
| `PLAN REVIEW INSPECTION.`, `ADMIN HEARING INSPECTION.`, `OTHER INSPECTION.` | `other` |
| `Inspection attempted.` | Left out, since nobody was inspected. Counted in `attempted` |

`TYPES` in `adapter.py` maps the permit types. An inspection type, permit type or wording that isn't listed still loads, as `other` or `unknown`, and shows up under `unknown_values` in the run's quality notes. An inspection dated in the future is left out and counted there too.

## Keys

- **Place:** `EstID`.
- **Inspection:** the place, the date and the type, like `KC2417|2026-12-01|routine`, with `|2` when that happens twice. If the county corrects a date or a type, it becomes a new inspection and the old one goes away.
- **Violation:** the inspection and the violation's place in the row.

## Fixtures

`backend/tests/fixtures/kitsap/` has 8 real places from Dec 29, 2026, without the page's scripts and form state. `tests/test_kitsap.py` covers the page, the mapping and the pull, and `tests/test_kitsap_db.py` the full run and the API.
