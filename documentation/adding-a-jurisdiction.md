# Adding a jurisdiction

A repeatable checklist for bringing a new county or city into Klybite. A model can help draft each step, and a person reviews every line before it ships.

Target: a jurisdiction on a platform we already support in under a day. A brand-new platform in a few days.

King County is the worked example throughout. Its adapter is in `backend/klybite/ingest/king/`. For a source with no download, look at Snohomish County in `backend/klybite/ingest/envision/`. When the details are only in PDF reports, look at Pierce County in `backend/klybite/ingest/accela/`.

## 1. Discover

Find the official source and write down:

- The platform (Socrata, EnvisionConnect, MyHealthDepartment, ArcGIS, plain HTML, PDF)
- How far back the history goes and how often it updates
- Its terms of use and `robots.txt`
- Whether it has coordinates, points, violation detail and its own grade

Use an official API if there is one. Follow [how we pull from a source](data-sources.md#how-we-pull-from-a-source). Government sources only, unless a maintainer approves otherwise. [Data sources](data-sources.md) lists what we know about the rest of Washington.

## 2. Reuse first

If an adapter for the platform already exists, add a config entry for the new jurisdiction instead of writing new code. Adapters are built per platform and take the jurisdiction as a parameter. Two platforms are covered so far:

- **Socrata.** `backend/klybite/ingest/socrata.py` is the shared client, with paging, retries and the app token. Every dataset has its own columns, so each one still needs a mapper.
- **EnvisionConnect.** `backend/klybite/ingest/envision/` handles the whole site, from the search to the mapping. A new county is a new `Portal` in `__init__.py` with its address, its search id and the code set it uses. Check its permit types and services against `SCHEMA.md` there, since each county names its own.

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

The Klybite tier needs a method for the jurisdiction's scoring family. Washington's red and blue points use `kly-wa-v3`. A different family (100-point scores, letter grades, pass or fail) gets its own method, documented in [methodology](methodology.md).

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

Run `klybite-ingest geocode` if the source has no coordinates. Confirm coverage is high, then spot-check 20 pins on a map against the street address. Every county needs its border on the map: add its state and county FIPS codes to `JURISDICTIONS` in `backend/klybite/ingest/boundaries.py`. The next run loads it. Until the county goes live, the map draws that border in dashed red, with its name and "In progress" inside it.

## 11. Enable and watch

Run `klybite-ingest run <source-slug>` and check `/v1/status`. The daily job on the server is `klybite-ingest run --all`, so a source joins it as soon as its adapter is on `main`. If it isn't ready to go live, set `paused_reason` in its migration and use `klybite-ingest resume <source-slug>` later. Watch the first week of daily runs for failures, stale data and agreement drops.
