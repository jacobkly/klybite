# Adding a jurisdiction

A repeatable checklist for bringing a new county or city into Klybite. A model can help draft each step, and a person reviews every line before it ships.

Target: a jurisdiction on a platform we already support in under a day. A brand-new platform in a few days.

King County is the worked example throughout. Its adapter is in `backend/klybite/ingest/king/`. For a source with no download, look at Snohomish County in `backend/klybite/ingest/envision/`. When the details are only in PDF reports, look at Pierce County in `backend/klybite/ingest/accela/`. For a list on one page, look at Whitman County in `backend/klybite/ingest/whitman/`. For a list in one PDF, look at Spokane County in `backend/klybite/ingest/spokane/`. For a page per place, look at Idaho in `backend/klybite/ingest/paragon/`.

## 1. Discover

Find the official source and write down:

- The platform (Socrata, EnvisionConnect, MyHealthDepartment, ArcGIS, plain HTML, PDF)
- How far back the history goes and how often it updates
- Its terms of use and `robots.txt`
- Whether it has coordinates, points, violation detail and its own grade

Use an official API if there is one. Follow [how we pull from a source](data-sources.md#how-we-pull-from-a-source). Government sources only, unless a maintainer approves otherwise. [Data sources](data-sources.md) lists what we know about the rest of Washington, Idaho and Oregon.

Find out who inspects. It's usually the county, and then the county is the jurisdiction. In Idaho it's a health district that covers several counties, and its site doesn't say which county a place is in. So the district is the jurisdiction, and all of its counties go in `JURISDICTIONS` so each one gets a border.

## 2. Reuse first

Most counties buy the same few systems, so work by platform and not by county. Find out what's behind the site first, then check [the list by platform](data-sources.md#by-platform). If there's a reader, add settings for the new county instead of new code. If the reader only knows one county so far, move what's different into settings and keep one reader.

Everything here is in `backend/klybite/ingest/`:

| You have | Start from |
| --- | --- |
| A Socrata dataset | `socrata.py` has paging, retries and the app token. Write a mapper for the columns |
| An EnvisionConnect site | `envision/`. Add a `Portal` in `__init__.py` with its address, search id and code set. Check its permit types against `SCHEMA.md` there |
| An Accela site with the standard permit search | `accela_permits/`. Add a `Portal`. If its report is another form, `report.py` needs to learn it |
| An Accela site with its own food lookup | `accela/`. It only knows Pierce County so far |
| A Paragon Inspections Online site | `paragon/`. Add a `Portal` and check its words against `SCHEMA.md` there |
| A whole list in a few requests, on a page or in a file | `small.py`. Write a `fetch` and a `parse`, and `run_small` does the schedule, the raw copy, the checks, the ratings and the pause. `whitman/` is the example for a page and `spokane/` for a PDF |
| A page for every place | `small.py` again. Write a `crawl` and a `parse`, and `run_crawled` does the rest. `paragon/` is the example |
| Places with no ID | `places.py` makes a steady key out of the name and address |
| Reports in PDF | `pdf.py` reads the text, tables and typed scans. Never use it on handwriting |
| Any other site | `polite.py` for every request. It names Klybite, waits between requests and listens to the site |

Washington counties also share the state form, so its items and points are already there: `items("us-wa-2024")`.

## 3. Register

Add a migration in `supabase/migrations/` (`npx supabase@3.2.0 migration new <name>`) with the `jurisdiction` and `source` rows:

- Slug, name, timezone
- Capabilities: coordinates, points, violations, native grade
- Attribution text exactly as the source asks for it, license and terms URL
- Expected update interval, which drives freshness monitoring
- Whether commercial reuse is allowed. If the source states no license, say no. The county still shows in the app and the API, and it just gets no bulk export

Migrations are append-only. `20261119234801_king_county_reference.sql` and `20261216230000_snohomish_county_reference.sql` are examples.

## 4. Describe the rating system

Reuse a `rating_system` row if the scale matches. Otherwise add one with its labels, ranks and a link to the official rules.

## 5. Capture samples

Save raw sample responses as test fixtures (`backend/tests/fixtures/<jurisdiction>/`) and write a `SCHEMA.md` next to the adapter with exact field names, example values and quirks. Fetch the source's own column list before writing the mapper.

## 6. Write the mapping

Map source rows to the staged models in `backend/klybite/ingest/staged.py`: establishments, inspections and violations. That includes establishment types, inspection types (routine, follow-up and so on), results and violation severity. A model can draft it from the samples. A person checks every line.

Rules that always apply:

- Store the official score, result and grade exactly as published.
- Every row keeps its source and the raw record it came from.
- Public IDs are stable. Once published, a place's ID never changes.
- Ingest is idempotent. Running twice on the same input changes nothing.
- If the county gives each counter in a store its own permit, put the counter's own name in `native_attributes.program_identifier`. Permits with the same name and address show as one store with its counters inside.

Add the source to `ADAPTERS` in `backend/klybite/ingest/run.py`.

## 7. Load violation codes

Add a content file in `backend/klybite/content/violations/` for the jurisdiction's code set, or add the new source to an existing code set's `sources` if it uses the same codes. Copy the official text, severity and default points exactly. Map each code to a category from `categories.toml`. Plain-language drafts get `status = "llm_draft"` until a maintainer approves them.

Run `klybite-ingest violation-codes` and check `violation_codes_unknown` in the output. It should be empty.

## 8. Native rating

If the source publishes a grade, store it as is. If its rules are written down, reproduce the grade from the inspections as a data check (King's is `backend/klybite/ratings/king_placard.py`) and measure agreement. Aim for 95% or better before trusting the data.

The Klybite tier needs a method for the jurisdiction's scoring family. Washington's red and blue points use `kly-wa-v3`. Idaho's two violation counts use `kly-id-v1`. `backend/klybite/ratings/methods.py` says which state gets which. A different family (100-point scores, letter grades, pass or fail) gets its own method, documented in [methodology](methodology.md).

## 9. Test

- Golden-output tests from the fixtures for the adapter and the rating.
- Two runs in a row with zero changes.
- Quality checks passing.

```sh
cd backend
uv run ruff check . && uv run ruff format .
uv run pytest
```

## 10. Check coordinates

Run `klybite-ingest geocode` if the source has no coordinates. If the source prints no city or ZIP, load the border first, since the lookup needs the county and its cities. Confirm coverage is high, then spot-check 20 pins on a map against the street address. Every county needs its border on the map: add its state and county FIPS codes to `JURISDICTIONS` in `backend/klybite/ingest/boundaries.py`. The next run loads it. Until the county goes live, the map draws that border in dashed red, with its name and "In progress" inside it.

## 11. Enable and watch

Run `klybite-ingest run <source-slug>` and check `/v1/status`. The daily job on the server is `klybite-ingest run --all`, so a source joins it as soon as its adapter is on `main`. If it isn't ready to go live, set `paused_reason` in its migration and use `klybite-ingest resume <source-slug>` later. Watch the first week of daily runs for failures, stale data and agreement drops.
