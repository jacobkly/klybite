# Data sources

Every source Klybite uses, what we take from it and the terms that come with it. Klybite uses government data only. Adding a non-government source (OpenStreetMap tags, review sites, menus) needs maintainer approval first, because those bring license obligations.

## Inspections

### King County, Washington

Public Health - Seattle & King County, [Food Establishment Inspection Data](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa).

| | |
| --- | --- |
| Source slug | `us-wa-king-socrata-r878` |
| Platform | Socrata (SODA API), `data.kingcounty.gov` |
| Dataset | `r878-4sxa`, 2021 to present, one row per violation |
| Updates | Every few days. Freshness is checked against the expected interval |
| License | Public domain per the portal. Attribute Public Health - Seattle & King County, link back, and don't imply endorsement |
| Adapter | `backend/klybite/ingest/king/`, field notes in `SCHEMA.md` there |

What to know:

- Rows are violations, not inspections. An inspection with 5 violations is 5 rows sharing `inspection_serial_num`. Never count rows as inspections.
- Higher scores are worse. The score is the sum of violation points.
- Everything arrives as strings, including numbers and dates.
- Some results (Complete, Not Accessible, Baseline Data) aren't health outcomes. We keep them as published and map them to a neutral result.
- Some inspections have no risk category or grade. Those places can't be compared with the placard and get medium confidence.
- The `grade` column is King County's placard. We store it as published and reproduce it as a data check (see [methodology](methodology.md)).
- Sync is incremental on Socrata's `:updated_at`, so corrections to old rows are picked up.
- A free Socrata app token raises the rate limit. It's optional. Set `SOCRATA_APP_TOKEN` in `.env`.

Older datasets:

- [`f29f-zza5`](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/f29f-zza5) and its spatial copy [`vbyt-shxd`](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspections-spatial-/vbyt-shxd) hold 2006 to November 2025. Both stopped updating when King County moved to its new Permit Center in December 2025. They're planned as a history backfill for inspections before 2021.

## Coordinates

| Provider | Used for | License |
| --- | --- | --- |
| [King County GIS address points](https://gis-kingcounty.opendata.arcgis.com/) | First choice for geocoding. The pin sits on the building | May be copied and shared, not sold ([terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights)) |
| [U.S. Census batch geocoder](https://geocoding.geo.census.gov/) | Second choice, and the coordinate used in the open export | Public domain |
| King County GIS parcels | Last resort, the middle of the parcel | Same as address points |

Because King County GIS data can't be resold, those coordinates are left out of the bulk export, which is CC BY 4.0. The export uses source or Census coordinates instead and leaves the rest blank.

## Area boundaries

| Provider | Areas | License |
| --- | --- | --- |
| [Census TIGERweb](https://tigerweb.geo.census.gov/), 1:500,000 cartographic layers | County, cities, census designated places, ZIP code areas (ZCTAs) | Public domain |
| [Seattle Neighborhood Map Atlas](https://data.seattle.gov/) | Seattle neighborhoods | Public domain (PDDL) |

An area is kept if at least 2% of it falls inside the county. Boundaries are loaded on demand with `klybite-ingest boundaries us-wa-king`, since they change once a year at most.

## Violation codes

The Washington State 4-digit report items (code set `us-wa-2024`) are copied exactly as they appear in King County's data, with their severity and default points. Klybite adds the category and plain-language text. See [methodology](methodology.md#violations-and-plain-language).

## What we publish

- The **API** returns attribution for every source behind a response in `meta.sources`.
- The **bulk export** (`/v1/export/us-wa-king.zip`) is a zip of LIVES-style CSVs (businesses, inspections, violations, feed info) plus a README. Official results are copied as published. Klybite's derived data in the export is CC BY 4.0. The underlying records keep their source's own terms.

## Next jurisdictions in Washington

After King, the most efficient path is shared platforms:

1. **Snohomish and Pierce.** Both on EnvisionConnect, so one adapter covers two large counties. Pierce only shows 2 years of history. Snohomish goes back to 2016.
2. **Thurston.** A plain HTML table with red, blue and total points.
3. **Clark, Benton-Franklin and Clallam.** One MyHealthDepartment adapter.
4. **Kitsap.** An ArcGIS map with an official placard since July 2025.
5. **Spokane.** Large but PDF only.

See [adding a jurisdiction](adding-a-jurisdiction.md) for the steps.
