# EnvisionConnect: Snohomish County

Food inspection results from the Snohomish County Health Department. Checked live on Dec 16, 2026.

EnvisionConnect is a product several health departments use for their public inspection site. Each county has its own address with the same API behind it, so a new county is a new `Portal` in `__init__.py`.

| | |
| --- | --- |
| Site | [snohomishonline.envisionconnect.com](https://snohomishonline.envisionconnect.com/#/pa1/search) |
| API | `https://snohomishonline.envisionconnect.com/api/pressAgentClient/` (JSON, the one the site itself uses) |
| License | None stated, on this site or on [snohd.org](https://www.snohd.org). So there's no bulk export of this county |
| Terms | The county's [website terms](https://www.snohomishcountywa.gov/1965/Website-Information) ask people not to use high-volume automated tools on its databases or to mass download them. They don't name this site. A maintainer decided in December 2026 to load it slowly, under the rules in `documentation/data-sources.md` |
| Attribution | Snohomish County Health Department, linking to the search page |
| robots.txt | None (404). The adapter waits 2 seconds between requests, meant for one pull a week |
| Coverage | A rolling window of about 3 years |
| Size | 3,088 places from 956 searches |

## Requests

Every request needs `PressAgentOid`, the site's id for its food search.

| Request | Returns |
| --- | --- |
| `POST searchFacilities` with `FacilityName`, `StreetName`, `City`, `Zip` | Matching places, 50 at most |
| `GET programs?FacilityId=` | A place's permits |
| `GET inspections?ProgramId=` | A permit's inspections, each with its violations |

**The search stops at 50 rows and doesn't say so.** There's no paging and no total. `crawl.py` narrows each full search until nothing comes back full, by ZIP code prefix and then by name. Afterwards it searches by first letter alone, which also finds places with no ZIP code. Anything that pass shows that the narrow searches missed is counted in `listing_gaps`, which should be 0.

Names and ZIP codes match from the start, not anywhere in the text. `%` is a wildcard, so it's never sent.

**A full load takes hours.** It's one request per place and one per permit, 2 seconds apart. Each place is saved as it arrives, so a stopped run picks up where it left off. Later pulls only fetch places whose `LastScore` or `attachmentId` changed, plus a twelfth of the rest to catch corrections.

## Fields

Place (from the search):

| Field | Notes |
| --- | --- |
| `FacilityId` | Like `FA0000196` |
| `FacilityName` | ALL CAPS |
| `Address` | One line with trailing spaces. The unit's label comes after its number, `711 112TH ST B1 STE`. Street directions are often missing, `100TH AVE` for 100th Ave W |
| `CityStateZip` | `MARYSVILLE WA 98271-8822 ` |
| `LastScore`, `attachmentId` | From the newest inspection. Together they tell us when there's a new one |

Permit:

| Field | Notes |
| --- | --- |
| `ProgramId` | Like `PR0006737` |
| `ProgramIdentifier` | The counter inside a bigger store, `Deli` or `Meat/Fish`. Often null |
| `ProgramCategory` | Only `FOOD` is kept |
| `PE_DESCRIPTION` | Permit type, often with seating and risk, `SEATING 0-50 - HIGH RISK`. `SEATING 0-151+` covers every size, so no seating is stored for it |
| `LastScore` | The place's score, not this permit's. Not used |

Inspection:

| Field | Notes |
| --- | --- |
| `Oid` | Unique per inspection |
| `activity_date` | `2026-11-19T00:00:00`. A local date, no timezone |
| `service` | See below |
| `score` | Total of red and blue points. Higher is worse |
| `violations` | See below |

Violation:

| Field | Notes |
| --- | --- |
| `Oid` | Unique per violation |
| `violation_code` | Two-digit item on the state form, `21` |
| `violation_description` | `21 - Proper cold holding temperatures (5 points if 42F to 45F)`. Stored as the official text |
| `violation_degree` | `1` or `2`. Which of two point values applies, and not always right |
| `v_memo` | The inspector's own notes. Kept in the raw store, never published, and stripped from the fixtures since it can name people |

## Not in the source

- **A grade for the place.** No placard, so there's no official rating to show.
- **Closures.** `closed_business` is empty, never `false`.
- **Pass or fail.** `result_normalized` is `unknown`.
- **Points per violation.** Worked out, see the next section.
- **Coordinates.** Geocoded with the Census.

## Points

The state form gives each item a severity and a number of points, and the county prints only the total. So each violation gets the form's points, and they only count when they **add up to the published score**. If they don't, the points and the red and blue totals are left empty and the inspection is counted in `points_unexplained`. Nothing is guessed.

Two items carry one of two values: 17 (hot holding, 25 or 5) and 21 (cold holding, 10 or 5). `violation_degree` is the first guess and the score has the last word. In a sample of 250 inspections, every total added up.

## Values and how Klybite maps them

| `service` | Klybite `inspection_type` |
| --- | --- |
| `ROUTINE INSPECTION` | `routine` |
| `ROUTINE INSPECTION - CHANGE OF OWNERSHIP` | `routine` |
| `REINSPECTION (NO FEE)` | `follow_up` |
| `REINSPECTION-FOOD  (FEE CHARGED)` | `follow_up` |

| `PE_DESCRIPTION` starts with | Klybite type |
| --- | --- |
| `SEATING` | `restaurant`, unless `ProgramIdentifier` names a grocery, bakery, meat or fish counter, or commissary |
| `MOBILE FOOD VEHICLE` | `food_truck` |
| `CATERING` | `caterer` |
| `SCHOOL KITCHEN`, `SCHOOL SATELLITE KITCHEN`, `SCHOOLS CENTRAL KITCHEN` | `school_lunch` |
| `DONATED FOOD DISTRIBUTING ORGANIZATION` | `institution` |
| `SCHOOL/YOUTH CONCESSION`, `CAMP/PARK FOOD SERVICE` | `other` |

`HIGH`, `MEDIUM` or `LOW` in the permit type is the risk level. Permits without one are `unknown`.

A service, permit type or violation code that isn't listed here still loads, as `other` or `unknown`, and shows up under `unknown_values` in the run's quality notes.

## Keys

- **Place:** `ProgramId`. One permit is one Klybite place, the same as King County, because each permit has its own inspections. A grocery store can be several.
- **Inspection:** `Oid`.
- **Violation:** `Oid`.

## Fixtures

`backend/tests/fixtures/snohomish/places.json` has real places with their permits and inspections, without the inspectors' notes. `tests/test_envision.py` covers the crawl and the mapping, and `tests/test_envision_db.py` the full run and the API with two counties.
