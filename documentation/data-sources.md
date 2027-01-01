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
| Status | Live, pulled once a week |
| Updates | The county adds inspections every working day. Klybite pulls once a week |
| License | None stated on the inspection site. Attribute the Snohomish County Health Department and link back |
| Terms | The county's [website terms](https://www.snohomishcountywa.gov/1965/Website-Information) ask people not to use high-volume automated tools on its databases or to mass download them. They don't name this site, which a vendor hosts, so it isn't clear they cover it. Checked December 2026 |
| Adapter | `backend/klybite/ingest/envision/`, field notes in `SCHEMA.md` there |

What to know:

- The terms are unclear about this site, so a maintainer decided in December 2026 to load it slowly under [our rules](#how-we-pull-from-a-source). If the county asks us to stop, we stop.
- There's no file to download. The site has a search that returns JSON, so we read that slowly, one request every 2 seconds, and keep what we've already fetched.
- A search shows 50 places at most and doesn't say when it was cut. We split searches until none come back full, then check the list a second way. The December 2026 check found 3,088 places and no gaps.
- The county gives each inspection a score and the place no grade, so these places have no official rating to show. We never fill one in.
- Only the total score is published, not the points for each violation. The points come from the state inspection form, and we use them only when they add up to the published score. See [methodology](methodology.md#red-points-where-a-county-only-publishes-a-total).
- It doesn't say when a place was closed. Closures are left out, not counted as zero.
- Inspectors' notes can name people. We keep them in the raw store and don't publish them.
- With no license stated, there's no bulk export for this county. The site and the API link to the county's own record instead.
- Every place is geocoded with the Census. The county often leaves the direction out of a street ("100th Ave" for 100th Ave W), so some can't be placed.

### Thurston County, Washington

Thurston County Public Health and Social Services, [Food Safety Look Up](https://www.thurstoncountywa.gov/departments/public-health-and-social-services/environmental-health/food-safety/food-safety-look-up).

| | |
| --- | --- |
| Source slug | `us-wa-thurston-lookup` |
| Platform | One page on the county's website |
| Coverage | About the last month, sometimes more. Older inspections leave the page |
| Status | Live, pulled once a week |
| License | None stated. Attribute Thurston County Public Health and Social Services and link back |
| Terms | The county's [website disclaimer](https://www.thurstoncountywa.gov/website-use-disclaimer) gives no warranty and says nothing about reuse. `robots.txt` allows the page. Checked December 2026 |
| Adapter | `backend/klybite/ingest/thurston/`, field notes in `SCHEMA.md` there |

What to know:

- It's one request a week for one page. We save the whole page each time.
- **Most places have one inspection, so they have no letter yet.** A letter needs two. The site says so on every Thurston place, and letters come as inspections add up.
- **It isn't a list of every restaurant.** We only have places inspected since we started. A place we don't have isn't closed or clean, we just haven't seen it.
- The county gives places no ID. We match them by name, address and counter. Names that look alike at one address stay apart until a person checks them.
- It publishes red, blue and total points. When they don't add up we leave them out and keep the violations.
- An inspection with a missing or impossible date is skipped until the county fixes it.
- It doesn't publish a type of inspection, so we count them all as routine. See [methodology](methodology.md#which-inspections-count).
- It doesn't publish closures or a grade, and we don't fill them in.
- Inspectors' notes can name people. We keep them in the raw store and don't publish them.
- With no license stated, there's no bulk export for this county.

### Pierce County, Washington

Tacoma-Pierce County Health Department, [food facility search](https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO).

| | |
| --- | --- |
| Source slug | `us-wa-pierce-accela` |
| Platform | Accela permit site, with a PDF report for each inspection |
| Coverage | About 4,500 food permits, the 10 newest inspections of each |
| Status | Not on Klybite yet. The reader is ready and tried on a small sample |
| License | None stated. Attribute the Tacoma-Pierce County Health Department and link back |
| Terms | None shown on the site, and it has no `robots.txt`. Checked December 2026 |
| Adapter | `backend/klybite/ingest/accela/`, field notes in `SCHEMA.md` there |

What to know:

- We wait 10 seconds between requests. The first load takes about 40 hours and a weekly one about 4.
- Points and violations are only in the PDF reports. We read the reports of routine inspections from the last 24 months.
- **A report has to add up before we use it.** Its violations, its totals and the score on the website all have to agree. If they don't, or the report is a picture, the inspection shows without points and doesn't count toward a rating.
- In a sample of 134 reports, 123 could be used (92%).
- The county gives places a rating like "Great" or "Okay" and [publishes the cutoffs](https://tpchd.org/professionals/food-safety/inspections-and-ratings/faq/). We show its rating as published and never work one out.
- The reports name people. We don't save the PDFs, only the lines with the points and violations.
- A new inspection can take up to a month to show up.
- With no license stated, there's no bulk export for this county.

### Kitsap County, Washington

Kitsap Public Health District, [food safety ratings](https://www.kitsappublichealth.org/foodsigns).

| | |
| --- | --- |
| Source slug | `us-wa-kitsap-foodscores` |
| Platform | A public map layer for the list of places, and one page of inspections for each |
| Coverage | About 1,300 open places and the last 3 years of inspections |
| Status | Live, pulled once a week |
| License | None stated. Attribute the Kitsap Public Health District and link back |
| Terms | None found. The site we read has no `robots.txt`. Checked December 2026 |
| Adapter | `backend/klybite/ingest/kitsap/`, field notes in `SCHEMA.md` there |

What to know:

- We wait 2 seconds between requests. The first load takes about 45 minutes and a weekly one about 12.
- In December 2026 we compared 22 places with the county's own pages, and every inspection, score and rating matched.
- The county scores inspections out of 100, and higher is better. We show the score as published.
- It describes violations in its own words, without points. The points come from the state inspection form, and we use them only when they add up to the published score. See [methodology](methodology.md#red-points-where-a-county-only-publishes-a-total).
- It publishes closures, and a rating like "Best" or "Okay" for each place. We show its rating as published and never work one out.
- The county's map hides the address of food trucks and some caterers, so we leave it out too.
- A new inspection with the same score as the last one can take up to a month to show up.
- With no license stated, there's no bulk export for this county.

### Mason County, Washington

Mason County Public Health and Human Services, [food safety inspections](https://masoncountywa.gov/departments/public_health/environmental_health/food_safety/food_safety_inspections.php).

| | |
| --- | --- |
| Source slug | `us-wa-mason-inspect2go` |
| Platform | Inspect2GO, a public portal with a search, the inspections of each place, and a PDF report for each inspection |
| Coverage | About 320 places, and inspections since August 2024 |
| Status | Not on Klybite yet. The reader is built and the county stays hidden until its data is loaded and checked |
| License | None stated. Attribute the county and link back |
| Terms | None found, and neither the portal nor the county's site has a `robots.txt`. Checked December 2026 |
| Adapter | `backend/klybite/ingest/mason/`, field notes in `SCHEMA.md` there |

What to know:

- We wait 2 seconds between requests.
- The violations are only in the PDF reports. We use a report's red and blue points only when its violations add up to the totals it prints.
- The county publishes no closures, no pass or fail and no rating of its own.
- The portal's answers and reports name people. We never save those parts, and we never save the PDFs.
- We leave out the street of food trucks, since it's often somebody's home.
- With no license stated, there's no bulk export for this county.

### Yakima County, Washington

Yakima Health District, [food inspections](https://www.yakimacounty.us/333/Food-Inspections).

| | |
| --- | --- |
| Source slug | `us-wa-yakima-powerbi` |
| Platform | A public Microsoft Power BI report with one table |
| Coverage | About 900 places, and inspections since September 2025. The county adds results once a month |
| Status | Not on Klybite yet. The reader is built and the county stays hidden until its data is loaded and checked |
| License | None stated. Attribute the health district and link back |
| Terms | Unclear. A maintainer decided on December 31, 2026 to use it, see below |
| Adapter | `backend/klybite/ingest/yakima/`, field notes in `SCHEMA.md` there |

What to know:

- **Why the terms are unclear.** The county's site says all rights reserved, and the page itself only says the results may not reflect current conditions. The report runs on Microsoft Power BI, and Microsoft's general terms limit its services to personal, non-commercial use and bar copying. On the other hand, the health district published these results for the public with a feature that lets anyone see the data behind the report. If the county asks us to stop, we stop.
- It takes about four requests, once a week, 2 seconds apart. Microsoft doesn't document the addresses we use, so they can change without notice. Then the pull fails and nothing changes on Klybite.
- Points and violations are typed by hand into one comment. We show the points as published, and points for each violation only when they add up to both numbers.
- There are no place IDs, so we tell places apart by name and address. A person decides which look-alikes are the same place.
- It publishes no closures as a field and no rating of its own.
- We leave out the street of food trucks, since it's often somebody's home.
- With no license stated, there's no bulk export for this county.

### Whitman County, Washington

Whitman County Public Health, [food inspection scores](https://whitmancountypublichealth.org/environmental-health/food-safety/inspections-inspection-scores/whitman-county-food-inspection-scores).

| | |
| --- | --- |
| Source slug | `us-wa-whitman-page` |
| Platform | One page on the health department's website |
| Coverage | 190 places, and inspections since 2008 |
| Status | Not on Klybite yet. The reader is built and the county stays hidden until its data is loaded and checked |
| License | None stated. Attribute Whitman County Public Health and link back |
| Terms | The site has no rule about automated requests or reuse, and its footer says all rights reserved. `robots.txt` allows the page. Checked December 2026 |
| Adapter | `backend/klybite/ingest/whitman/`, field notes in `SCHEMA.md` there |

What to know:

- It's one request a week for one page.
- **Most places have no letter yet.** A letter needs two routine inspections in the last two years, and about 20 places have them.
- **Almost no places are on the map.** The county gives a town and no street for nearly all of them. They still show in search and lists.
- It publishes red, blue and total points, and points for each violation. We show them as they are.
- It has no field for results or closures. Some notes hold one in a fixed sentence, like "This is a failed inspection", and we only read those sentences. The rest of a note can name people, so we keep it in the raw store and don't publish it.
- We leave out the street of food trucks, since it's often somebody's home.
- With no license stated, there's no bulk export for this county.

### Spokane County, Washington

Spokane Regional Health District, [food inspection violations](https://assets.srhd.org/assets/media/documents/FoodReportWebsite.pdf).

| | |
| --- | --- |
| Source slug | `us-wa-spokane-report` |
| Platform | One PDF that comes out about once a year |
| Coverage | About 2,000 places, and inspections from December 2024 to January 2026 |
| Status | Not on Klybite yet. The reader is built and the county stays hidden until its data is loaded and checked |
| License | None stated. Attribute Spokane Regional Health District and link back |
| Terms | The site has no rule about automated requests or reuse. `robots.txt` allows the file and asks for 3 seconds between requests. Checked December 2026 |
| Adapter | `backend/klybite/ingest/spokane/`, field notes in `SCHEMA.md` there |

What to know:

- It's one request a month for one file.
- **The points are ours.** The county publishes violations but no points, score or result, so we add the red points up from the state form. The [methodology](methodology.md#red-points-where-a-county-publishes-none) says how. We never show them as the county's own.
- **A few places get no letter for that.** Hot and cold holding can cost two different amounts. When that could change the letter, we don't give one. That was 55 places when we checked.
- **Most places have no letter yet.** A letter needs two routine inspections in the last two years, and about 740 places have them.
- **The data gets old.** Without a new list, places start losing their letters in 2027.
- It publishes no closures.
- It prints no city or ZIP. About 86% of places are on the map. The rest have an address that Census can't find, or that more than one town has.
- There's no permit number, so a place with two permits shows as one place.
- We leave out the street of food trucks, since it's often somebody's home.
- With no license stated, there's no bulk export for this county.

### Southeastern and Eastern Idaho

[Southeastern Idaho Public Health](https://www.inspectionsonline.us/id/bannockpocatello/inspect.nsf/) in Pocatello and [Eastern Idaho Public Health](https://www.inspectionsonline.us/id/bonnevilleidahofalls/inspect.nsf/) in Idaho Falls.

| | |
| --- | --- |
| Source slugs | `us-id-southeastern-paragon`, `us-id-eastern-paragon` |
| Platform | Paragon Inspections Online |
| Coverage | 16 counties. Southeastern has Bannock, Bear Lake, Bingham, Butte, Caribou, Franklin, Oneida and Power, with about 990 places. Eastern has Bonneville, Clark, Custer, Fremont, Jefferson, Lemhi, Madison and Teton, with about 1,420 places. Inspections go back to 2010 |
| Status | Not on Klybite yet. The reader is built and both areas stay hidden until their data is loaded and checked |
| License | None stated. Attribute the health district and link back |
| Terms | No `robots.txt`, and no terms on the search pages. Checked December 2026 |
| Adapter | `backend/klybite/ingest/paragon/`, field notes in `SCHEMA.md` there |

What to know:

- **One area per health district.** In Idaho the district inspects, not the county, and its site never says which county a place is in. So each district is one area on Klybite. Every county in it still has its own border.
- There's no download, so we read a page for each place and each report, 3 seconds apart. The first load takes 4 to 6 hours for each site. After that it's once a week.
- It publishes two scores, one for risk factors and one for good retail practices. We show them as they are. The [methodology](methodology.md#idaho-method-kly-id-v1) says how they become a letter.
- We read violations for the last three years. Older inspections keep their scores.
- It publishes no pass or fail, no closures and no rating of its own.
- Inspectors' comments are on the page. We never save them.
- We leave out the street of food trucks, since it's often somebody's home.
- With no license stated, there's no bulk export for these areas.

### Central Idaho

Central District Health in Boise, [permit search](https://aca-prod.accela.com/CDH/Cap/CapHome.aspx?module=EnvHealth&TabName=EnvHealth).

| | |
| --- | --- |
| Source slug | `us-id-central-accela` |
| Platform | Accela permit pages, with the reports attached as PDFs |
| Coverage | Ada, Boise, Elmore and Valley counties, about 3,050 places. Every inspection's date and result. Violations only since about August 2026 |
| Status | Not on Klybite yet. The reader is built and the area stays hidden until its data is loaded and checked |
| License | None stated. Attribute Central District Health and link back |
| Terms | No `robots.txt`, and no terms shown. The search is open without an account. Checked December 2026 |
| Adapter | `backend/klybite/ingest/accela_permits/`, field notes in `SCHEMA.md` there |

What to know:

- It's one request every 10 seconds, so the first load takes 1.5 to 2 days. After that it's once a week.
- **The counts are ours.** The report has no score, so we add up its ticked items the way the state rule does. We never show them as the district's own.
- **Most places have no letter yet.** A letter needs two routine inspections with counts. Reports from before about August 2026 are scans of handwriting, and we don't read those.
- The reports name people. We save which boxes are ticked and nothing else.
- Every permit has the same type, so we can't tell a restaurant from a store. Food trucks and temporary stands have their own permits, and we don't load them.
- It publishes no closures and no rating of its own.
- With no license stated, there's no bulk export for this area.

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

An area is kept if at least 2% of it falls inside the county. A run loads the boundaries of any county that has none yet. An Idaho health district gets the border of each of its counties. They change once a year at most, so after that they're refreshed by hand with `klybite-ingest boundaries us-wa-king` or another county's slug.

## Violation codes

The Washington State 4-digit report items (code set `us-wa-2024`) are copied exactly as they appear in King County's data, with their severity and default points. Snohomish, Thurston, Pierce, Kitsap, Mason, Yakima, Whitman and Spokane counties use the same state form, and we match their violations by the 2-digit item number and its points. Kitsap doesn't print the number, so we match its wording to the item first. Klybite adds the category and plain-language text. See [methodology](methodology.md#violations-and-plain-language).

Idaho has two code sets. `us-id-food-code` has the sections of the food code that Southeastern and Eastern Idaho cite, like 3-501.16. `us-id-inspection-report` has the 56 items on Central District Health's report.

## What we publish

- The **API** returns attribution for every source behind a response in `meta.sources`.
- The **bulk export** (`/v1/export/us-wa-king.zip`) is a zip of LIVES-style CSVs (businesses, inspections, violations, feed info) plus a README. Official results are copied as published. Klybite's derived data in the export is CC BY 4.0. The underlying records keep their source's own terms. A county only gets an export when every source it uses allows reuse, so there's none for Snohomish, Thurston, Pierce, Kitsap, Mason, Yakima, Whitman, Spokane or Idaho.

## How we pull from a source

Every county gets the same rules. They matter most for the ones with no download, where we have to read the site a page at a time.

1. **Take the easy way first.** Use an official download or API if there is one. If there isn't, ask the health department for a file when you can.
2. **Read the terms and `robots.txt` before writing any code.** Copy what they say into this page, with the date. If they clearly rule out what we do, don't load the county. If it's unclear, a maintainer decides, and the decision goes on this page.
3. **Say who we are.** Every request carries a user agent that names Klybite and links to the site. No proxies, no changing addresses, no pretending to be a browser, no getting around a login or a captcha.
4. **Go slowly.** One request at a time. Wait 2 seconds between them on a site with no download, and longer if the site asks with a `Retry-After` header.
5. **Pull once a week at most** from a site with no download. The daily job checks which counties are due and leaves the rest alone.
6. **Don't ask twice.** Save everything as it arrives. After the first load, only fetch places with a new inspection and a small slice of the oldest ones.
7. **Stop when we're turned away.** A 401, 403 or repeated 429 from a site like that pauses the county by itself. A person finds out why before resuming it.
8. **Stop when we're asked.** If a health department asks us to stop, pause the county that day and write back.
9. **Leave people out.** Inspectors' notes can name someone, so they're never published.

```sh
klybite-ingest pause us-wa-snohomish-envision "the county asked us to stop"
klybite-ingest resume us-wa-snohomish-envision
```

A paused county stays on the site with what we already have. After a few days the site says its ratings may be behind.

## Next jurisdictions in Washington

We checked all 39 counties in December 2026. Nine have a reader: King, Snohomish, Thurston, Pierce, Kitsap, Mason, Yakima, Whitman and Spokane. This is where the other 30 stand.

**Possible**

- **Asotin.** Small. Its [database](https://ac-hd.org/food-inspection-database/) has the same fields as Whitman's page, so it can share that reader. The page was broken for everyone when we checked.

**Public, but handwritten.** The reports are scans of forms filled in with a pen. Computers misread handwriting, and a wrong digit is a wrong rating, so we don't guess.

- **Ferry, Stevens and Pend Oreille** share one health district, on Accela.
- **Cowlitz** keeps its reports in Laserfiche. It also has an open map layer of its food places, with coordinates.

**The rules don't allow it.** We leave these out.

- **Kittitas.** The county's website terms only allow use for official county business. Its food inspection page is also missing.
- **Pacific.** `robots.txt` disallows the whole site.
- **Chelan and Douglas** share one health district. `robots.txt` on its portal disallows the search.

**Turned our program away.** We don't work around that. A person can still look at these sites in a browser.

- **Clark, Benton, Franklin, Clallam, Columbia, Grant, Grays Harbor, Island, Okanogan and Walla Walla** use one platform, MyHealthDepartment, which refuses our requests.
- **Whatcom, Jefferson and Skamania** have their own pages, which refuse them too.
- **Garfield.** The site refused us, so we don't know if it has inspections.

**Nothing online that we found.** Adams, Klickitat, Lewis, Lincoln, San Juan, Skagit and Wahkiakum. Skagit says its reports aren't online right now.

## Next jurisdictions in Idaho

We checked all 44 counties in December 2026. Seven public health districts do the inspections, so there are seven sources, not 44. Three of them have a reader: Southeastern, Eastern and Central, which cover 20 counties. This is where the other 24 stand.

**Needs a decision**

- **Southwest (Caldwell)** covers Adams, Canyon, Gem, Owyhee, Payette and Washington. Its Hedgerow [portal](https://swdh3.hedgerowsoftware.com/#/740ffdbb-3436-43c6-ace5-eb107c5061e7/disclosure) is public and needs no sign in, but it opens with a box to accept. We stopped there and haven't seen the data.

**The rules don't allow it**

- **South Central (Twin Falls)** covers Blaine, Camas, Cassia, Gooding, Jerome, Lincoln, Minidoka and Twin Falls. `robots.txt` on its portal disallows the whole site.

**Turned our program away**

- **Panhandle (Coeur d'Alene)** covers Benewah, Bonner, Boundary, Kootenai and Shoshone. It answers with a captcha.

**Not online right now**

- **North Central (Lewiston)** covers Clearwater, Idaho, Latah, Lewis and Nez Perce. Its page said food inspections were under maintenance. Check again.

## Next jurisdictions in Oregon

We checked in December 2026 and found nothing we can load. The state puts inspections from its counties on [one portal](https://inspections.myhealthdepartment.com/oregon) run by MyHealthDepartment, which refuses our requests. We don't work around that. A person can still look places up there in a browser.

We also tried the website of each of the 36 counties, looking for a separate list.

- **Clackamas, Clatsop, Coos, Deschutes, Hood River, Josephine, Lane, Marion, Multnomah, Sherman, Wasco, Washington and Yamhill** send people to that same portal.
- **Lane** also has an open [map layer](https://lcmaps.lanecounty.org/arcgis/rest/services/Health/Restaurants/MapServer/0) of about 1,200 places. It has no inspections. Its `Score` field is how well the address matched, not a health score.
- **Jackson** links to an older HealthSpace page for its scores. That site's security certificate has expired, so it looks abandoned.
- **Douglas, Jefferson and Malheur** refused our program. We couldn't open the sites for **Benton, Harney and Union**.
- We found no separate list for the rest.

If the portal ever allows programs, one reader would cover the whole state.

## By platform

Counties buy the same few systems, so one reader can cover many. Look here before you write a new one.

| Platform | Reader | Where |
| --- | --- | --- |
| Socrata | `socrata.py` is shared, each dataset needs a mapper | King |
| EnvisionConnect | `envision/`, a new county is a few settings | Snohomish |
| Accela, standard permit pages | `accela_permits/`, a new area is a few settings and its report form | Central Idaho (Boise) |
| Accela, its own food lookup | `accela/`, built for Pierce so far | Pierce. Washington's northeast three are on Accela with scans |
| Inspect2GO | `mason/`, built for Mason so far | Mason |
| Power BI | `yakima/`, built for Yakima so far | Yakima |
| The county's own site | `kitsap/`, a map layer plus a page for each place | Kitsap |
| A list on one page or in one file | `small.py` runs it, each list needs a `parse` | Whitman, Spokane, later Asotin. Thurston has its own run |
| PDF reports | `pdf.py` reads text and tables | Pierce, Mason, Spokane and Central Idaho use it |
| Paragon Inspections Online | `paragon/`, a new area is a few settings | Southeastern and Eastern Idaho |
| Hedgerow | None yet | Caldwell and Twin Falls, see above |
| MyHealthDepartment | None. It refuses programs | Ten Washington counties and all of Oregon, see above |

See [adding a jurisdiction](adding-a-jurisdiction.md) for the steps.
