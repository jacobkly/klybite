# Food facility inspections: Pierce County

Food inspections from the Tacoma-Pierce County Health Department. Checked live on Dec 28, 2026.

| | |
| --- | --- |
| Site | [Food facility search](https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO), an Accela permit site. No API |
| License | None stated. So there's no bulk export of this county |
| Terms | None shown |
| robots.txt | The site has none |
| Coverage | Every food permit, about 4,500, with the 10 newest inspections of each |
| Pace | One request every 10 seconds, one pull a week |

## Shape

There are three things to read, and all of them stay as published in the raw store except the PDFs.

1. **The list** (`client.listing`). An empty search, then the site's own CSV button. `Business Name`, `Business Name 2` (the permit type), `License Number`, `Address`, `City`, `Zip`. Food permits start with `PR` or `FEP`. There are no dates in it.
2. **A page for each place** (`page.py`). Grade, score, and up to 10 inspections with an ID, date, type and result.
3. **A PDF for each inspection** (`report.py`). Points and violations are only here. We read the ones for routine inspections in the last 24 months, which is what a rating uses.

**The PDFs name people** and carry notes, phone numbers and signatures. They're read in memory and never saved. We keep the file's SHA-256 and the printed lines with the permit, date, points and violations.

## Reading a report

`klybite/ingest/pdf.py` gives the lines with their position and whether they're bold. A violation is a bold line like `2110 Proper cold holding temperatures ... 5`, and a long title goes on in the line below. Newer reports print four digits and older ones two.

A report only counts when all of this is true:

- red + blue = total, and the red number is the same in both places it's printed
- every violation is an item on the state form, with points the form allows
- the red violations add up to the red points, and the blue ones to the blue points
- the permit and date are the ones we asked for
- the score on the place's page is the same, when the page shows one for that inspection

**Some reports are pictures** (about 3 in 100), so we read those with OCR ([Tesseract](https://github.com/tesseract-ocr/tesseract), in the Docker image). It mixes up characters and can't see bold, so the checks are different:

- a line is only kept when it has the state form's own words, so a note is never saved
- it must print the ID of the inspection we asked for. The permit number and the two sums in the corner aren't used, OCR gets their zeros wrong. Reports from before July 2025 print another kind of ID, so a picture that old isn't used
- OCR often misses a lone "5". Points are only filled in when the item has one possible value or the title names it ("5 pts if 42F to 45F")
- the date, the page's score, the red points and the blue points still have to match
- the title we save is the county's own, from a report in the same pull that has it as text. When there's none like it, the report isn't used

`reports_ocr` counts the pictures we could use.

When a check fails, the inspection keeps its date, type and result, its points stay empty, and it doesn't count toward a rating. `reports_unread` in the run counts each reason.

**Some inspections have no report we could read.** `reports_unread` gives the site's own reason:

- `the county has no report`: the site says "No documents were found"
- `too big for the county's own site`: the site shows an error about `maxJsonLength` instead of the PDF, to everyone

Both are asked for again when the place's page is due, in case the county adds or replaces the file. Sometimes the file is another document, like a food storage plan. That counts as `not the usual form`.

**Booked visits aren't inspections.** The page lists them with a date in the future and the result "Scheduled" or "Rescheduled". They stay in the raw store and we don't show them. While one is the first row, the page's score is 0 and its grade is empty, so that 0 isn't compared with an older report.

## Mapping

| Field | From |
| --- | --- |
| `source_business_id` | License number |
| `source_inspection_id` | License number and the site's inspection ID |
| `inspection_type`, `result_normalized` | `INSPECTION_TYPES` and `RESULTS` in `__init__.py`. An unknown one is counted in `unknown_values` |
| `closed_business` | The result starts with "FSE is closed" |
| `score`, `red_points`, `blue_points` | The report. The score is the total |
| `native_code` | The state form's two-digit item |
| `establishment_type`, `risk_level` | The permit type. Only a few types name a risk, the rest are `unknown` |
| `published_rating` | The page's grade, as is. Empty when the page shows none |

- **The four-digit numbers for items 17 and 21 are the other way round from King County's.** Here 2110 is the 5 point one and 2120 the 10 point one. So we link by the item and its points, and never by the four digits.
- **The page's "Score" is only the red points.** The report's total includes the blue ones.
- **We don't work out the grade ourselves.** The county's [FAQ](https://tpchd.org/professionals/food-safety/inspections-and-ratings/faq/) gives the cutoffs over the last 4 routine inspections: Great is 135 red points or fewer, Okay is 136 to 299 and Needs to Improve is 300 or more. It doesn't say what happens with only 2 or 3, and a place gets its rating after the second.
- **The grade has no rank.** The map names a rank with King County's words, so a "Great" ranked 1 would read as "Excellent". Until that changes, the map's official rating filter puts these places under "No official rating".
- Only a reinspection is a `follow_up`. Compliance visits also happen at places that passed, so they're `other`.
- `region` is always WA. The list has typos like "WW".

## A pull

The list has no dates, so the only way to see a new inspection is to open the place's page. A pull opens the pages we don't have and the oldest quarter of the rest, then the reports we haven't read. So a new inspection shows up within about a month.

| | Requests | Time |
| --- | --- | --- |
| First pull | about 4,500 pages and 10,000 reports | about 40 hours |
| Weekly pull | about 1,100 pages and 200 reports | about 4 hours |

Each place is saved as soon as it's done, so a pull that stops picks up where it left off. Nothing reaches the database until every place is in. A 401, 403 or repeated 429 pauses the source.

A page that shows fewer than 10 inspections shows all of them, so one that's missing from it was taken down. With 10, the older ones we saved are kept.

## Not shown yet

The source isn't `active` and `run --all` leaves it out (`BY_NAME_ONLY` in `run.py`). Run it by name. The API leaves out every place whose source isn't active, so nothing shows until a migration turns it on.

On Dec 28, 2026 we tried 60 random places, not the whole county. 123 of 134 reports (92%) could be used. The other 11:

- 4 are pictures with no text. OCR was added after that and reads all 4
- 2 show another score than the place's page
- 2 aren't the usual form
- 2 have no PDF. One of those visits was rescheduled
- 1 is another place's report

Every violation we read matched a state code.

On Dec 29, 2026, 613 places into the first pull, 859 of 949 could be used. We opened some of the rest: booked visits, no report, a report too big for the site, and another document. In the 20 where the page shows another score, the report adds up and the county's two numbers just differ, so we use neither.
