# Paragon Inspections Online

Food inspections from two Idaho health districts that use the same system. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| Source | [Southeastern Idaho](https://www.inspectionsonline.us/id/bannockpocatello/inspect.nsf/) (Pocatello) and [Eastern Idaho](https://www.inspectionsonline.us/id/bonnevilleidahofalls/inspect.nsf/) (Idaho Falls) |
| License | None stated. So there's no bulk export |
| Terms | None on the search pages |
| robots.txt | None |
| Coverage | Inspections since 2010, with both scores. We fetch the violations of the last three years |
| Size | 992 places in Southeastern Idaho and 1,422 in Eastern Idaho |

Plain web pages, no sign in, no captcha. One request every 3 seconds. Each site is a `Portal` in `__init__.py`, so a new one is a new entry there. Check its inspection and place types against the tables below first, because the two sites already use different words.

The first load takes 4 to 6 hours for each site. After that, a pull once a week fetches the list and a quarter of the places.

## Pages

| Page | Address | What we read |
| --- | --- | --- |
| List | `SearchEstabNT?SearchView&Query=…` | ID, name and address of every food place |
| Place | `vw_InspectionsPubSumm-NT?OpenView&RestrictToCategory={place}` | Date, type and both scores of every inspection |
| Report | `(ag_dspPubDetail)?OpenAgent&pUNID={inspection}` | Type of place, and the violations |

**A search shows 1,000 places at most.** The list says how many it found, and a pull fails when we read a different number. Idaho Falls has more than 1,000, so it's two searches: the pages with the phrase "idaho falls" and the ones without it. If one of those fills up too, the pull fails and it needs another split.

**The two sites lay out a violation differently.** Idaho Falls leaves out cells that Pocatello has. So each violation is read by itself. A report says how many risk factor violations it has, and one where we read fewer is refused. Its scores still show, since those come from the place's page. The site's count is now and then one lower than its own list.

## Scores

| Field | Column | Meaning |
| --- | --- | --- |
| `score`, `red_points` | RF | Risk factor and intervention violations |
| `blue_points` | GRP | Good retail practice violations |

A repeat violation counts once more in each. These are the district's own numbers, and we never work them out from the violations. Lower is better. No pass or fail, closure or rating is published.

## Values and how Klybite maps them

| Inspection type | Klybite `inspection_type` |
| --- | --- |
| Routine, Regular Inspection, Ad Hoc Routine | `routine` |
| Follow-Up | `follow_up` |
| Complaint | `complaint` |
| Pre-Operational, Pre-Opening/Investigation | `pre_opening` |
| VCR, Modified HACCP, Enforcement, Quarterly, Papered, Final, Other | `other` |

A VCR is a correction report the place sends in. Nobody visited, so we don't open it.

The type of place is only on the reports, as "Type - Detail", and we use the newest one. The start of it decides the Klybite type, see `TYPES` in `adapter.py`. An unlisted value loads as `other` and shows up under `unknown_values` in the run's quality notes.

We leave out the street of mobile food places, since it's often somebody's home. Inspectors' comments and phone numbers are on the page too, and we never save them.

## Violation codes

The regulation code is a section of the food code, like `3-501.16(A)(2)`. We keep the section, `3-501.16`. Some come as `_2-301.14__WHEN,` and mean `2-301.14`. The code set is `us-id-food-code`.

## Keys

- **Place** and **inspection:** the site's own 32-character IDs.
- **Violation:** the inspection's ID and its place in the report.

## Addresses

Street, city and ZIP in one line, with no state and no county. Cities are typed by hand and have typos.

## Tests

`tests/test_paragon.py` and `tests/test_paragon_db.py` build their own pages with made-up places.
