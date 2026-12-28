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
- Every refresh gives all rows the same `:updated_at`, so there's nothing to sync by. When the dataset has changed we fetch all of it and compare each row by hash, which also picks up corrections to old rows.
- The county takes places out of the dataset, about 4 a day, without saying if they closed, moved or changed permit. We keep the place and its record, set its status to `unknown`, and leave it out of the map, lists, search and counts. Its own page says the county no longer lists it. If it comes back, so does the place. A pull that's missing more than 10% of the places fails instead.
- A free Socrata app token raises the rate limit. It's optional. Set `SOCRATA_APP_TOKEN` in `.env`.

### King County history, 2006 to 2020

Public Health - Seattle & King County, [Food Establishment Inspections (spatial)](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspections-spatial-/vbyt-shxd).

| | |
| --- | --- |
| Source slug | `us-wa-king-socrata-vbyt` |
| Dataset | `vbyt-shxd`, 2006 to November 2025, one row per violation |
| Updates | None. It stopped when King County moved to its new Permit Center in December 2025 |
| License | Public domain, same terms as the current dataset |
| Adapter | `backend/klybite/ingest/king/legacy.py` |

It has the same columns as the current dataset, under the county's old business IDs (`PR0089260` instead of `PFE-PR-3147569`). [`f29f-zza5`](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/f29f-zza5) is the same data without the map column.

How we use it:

- **Only inspections before 2021.** From 2021 on, the current dataset is the live record and wins. A visit that's in both is taken from the current one.
- **Linking places.** Inspection serial numbers carried over between the systems with a `PFE-` prefix, so an old business is linked to the current place it shares visits with. If it shares none, it's linked to a current place with the same name, street address and ZIP code, as long as exactly one matches. Each link records how it was made.
- **No new places.** A business that closed before 2021, or can't be linked, isn't added. Its rows are still kept in the raw store as published.
- **No place details.** Names, addresses and types come from the current dataset. The old data only adds older inspections and an earlier first seen date.
- **Kept as published.** Old results like `Incomplete` or `Not Accessible` are stored as is and treated as neutral. Violations from 2006 to 2008 have no code in their text, so they get no category.
- Its `grade` column isn't the placard, so it isn't used.

### Snohomish County, Washington

Snohomish County Health Department, [food inspection results](https://snohomishonline.envisionconnect.com/#/pa1/search).

| | |
| --- | --- |
| Source slug | `us-wa-snohomish-envision` |
| Platform | EnvisionConnect, `snohomishonline.envisionconnect.com` |
| Coverage | About the last 3 years, one record per inspection |
| Status | Built, not live. Paused until the terms below are settled |
| Updates | The county adds inspections every working day. Klybite would pull once a week |
| License | None stated on the inspection site. Attribute the Snohomish County Health Department and link back |
| Terms | The county's [website terms](https://www.snohomishcountywa.gov/1965/Website-Information) ask people not to use high-volume automated tools on its databases or to mass download them. They don't name this site, which a vendor hosts, so it isn't clear they cover it. Checked December 2026 |
| Adapter | `backend/klybite/ingest/envision/`, field notes in `SCHEMA.md` there |

What to know:

- Don't load this county on a public server until the health department has said yes or sent a data file.
- There's no file to download. The site has a search that returns JSON, so we read that slowly, one request every 2 seconds, and keep what we've already fetched.
- A search shows 50 places at most and doesn't say when it was cut. We split searches until none come back full, then check the list a second way. The December 2026 check found 3,088 places and no gaps.
- The county gives each inspection a score and the place no grade, so these places have no official rating to show. We never fill one in.
- Only the total score is published, not the points for each violation. The points come from the state inspection form, and we use them only when they add up to the published score. See [methodology](methodology.md#red-points-where-a-county-only-publishes-a-total).
- It doesn't say when a place was closed. Closures are left out, not counted as zero.
- Inspectors' notes can name people. We keep them in the raw store and don't publish them.
- With no license stated, there's no bulk export for this county. The site and the API link to the county's own record instead.
- Every place is geocoded with the Census. The county often leaves the direction out of a street ("100th Ave" for 100th Ave W), so some can't be placed.

## Coordinates

| Provider | Used for | License |
| --- | --- | --- |
| [King County GIS address points](https://gis-kingcounty.opendata.arcgis.com/) | First choice in King County. The pin sits on the building | May be copied and shared, not sold ([terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights)) |
| [U.S. Census batch geocoder](https://geocoding.geo.census.gov/) | Second choice in King County and the only one elsewhere. Also the coordinate used in the open export | Public domain |
| King County GIS parcels | Last resort in King County, the middle of the parcel | Same as address points |

Because King County GIS data can't be resold, those coordinates are left out of the bulk export, which is CC BY 4.0. The export uses source or Census coordinates instead and leaves the rest blank.

## Area boundaries

| Provider | Areas | License |
| --- | --- | --- |
| [Census TIGERweb](https://tigerweb.geo.census.gov/), 1:500,000 cartographic layers | County, cities, census designated places, ZIP code areas (ZCTAs) | Public domain |
| [Seattle Neighborhood Map Atlas](https://data.seattle.gov/) | Seattle neighborhoods | Public domain (PDDL) |

An area is kept if at least 2% of it falls inside the county. Boundaries are loaded on demand, one county at a time, with `klybite-ingest boundaries us-wa-king` or `us-wa-snohomish`, since they change once a year at most.

## Violation codes

The Washington State 4-digit report items (code set `us-wa-2024`) are copied exactly as they appear in King County's data, with their severity and default points. Snohomish County uses the same state form with 2-digit item numbers, so its violations map to the same codes. Klybite adds the category and plain-language text. See [methodology](methodology.md#violations-and-plain-language).

## What we publish

- The **API** returns attribution for every source behind a response in `meta.sources`.
- The **bulk export** (`/v1/export/us-wa-king.zip`) is a zip of LIVES-style CSVs (businesses, inspections, violations, feed info) plus a README. Official results are copied as published. Klybite's derived data in the export is CC BY 4.0. The underlying records keep their source's own terms. A county only gets an export when every source it uses allows reuse, so there's none for Snohomish.

## Next jurisdictions in Washington

After King and Snohomish, the most efficient path is shared platforms:

1. **Thurston.** A plain HTML table with red, blue and total points.
2. **Clark, Benton-Franklin and Clallam.** One MyHealthDepartment adapter.
3. **Kitsap.** An ArcGIS map with an official placard since July 2025.
4. **Pierce.** Moved to [Accela](https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO), checked December 2026. Each place has its official score and grade, but an inspection's points and violations are only in a PDF. Ask the health department for a data file before parsing those.
5. **Spokane.** Large but PDF only.

See [adding a jurisdiction](adding-a-jurisdiction.md) for the steps.
