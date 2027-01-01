# Accela permit pages

Food permits on Accela's standard public pages, with the inspection reports attached as PDFs. Only Central District Health in Boise, Idaho for now. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| Source | [Central District Health permit search](https://aca-prod.accela.com/CDH/Cap/CapHome.aspx?module=EnvHealth&TabName=EnvHealth) |
| License | None stated. So there's no bulk export |
| Terms | None shown. The search is open without an account |
| robots.txt | None |
| Coverage | Every inspection's date, type and result. Violations only from typed reports, which start around August 2026 |
| Size | 3,053 open places. Temporary and mobile food are separate permit types, and we don't load them |

Pierce County is on Accela too, with a food lookup of its own in `ingest/accela`. What both need is imported from there.

One request every 10 seconds, so the first load takes 1.5 to 2 days. It saves each place as it goes and can stop and pick up again. After that, a pull once a week opens the new permits and a quarter of the rest.

## Pages

There's no API, so `client.py` presses the same buttons a person would. It never signs in, and it never opens anything about fees or payments.

| Step | What we read |
| --- | --- |
| Search for the permit type, then the list download (CSV) | Permit number, name, address, status |
| Search for one permit number, which opens its page | Permit type and status |
| The page's inspection list, five at a time | Number, date, type and result of each one |
| The page's list of files | The typed reports, named `SEP_INSPECTIONREPORT_….PDF` |
| A report | See below |

The inspection list says how many there are. If we end up with a different number, the place is left for the next pull. We keep permits that are `Active` or `About to Expire`.

## Reports

A typed form with 56 items. Items 001 to 029 are risk factors and 030 to 056 are good retail practices. Each item has six boxes: IN, OUT, COS (corrected on site), OUT(Repeat), N/A and N/O.

`report.py` reads a PDF as it arrives and keeps the inspection's number, day, purpose and result, and which boxes are ticked. Nothing else is saved, because the form has names, phone numbers, email addresses and signatures on it. The PDF itself is never written to disk.

A report only counts when all 56 items were read whole, no item has two answers, and its number and day match the permit page. Anything else is counted under `reports_unread` in the run's quality notes. Older reports are scans of handwriting, and we don't read those.

A follow-up's report ticks the old violations again, fixed or not. So a follow-up only has its result.

## Scores

**The counts are ours.** The form has no score, so we add up the ticked items, with each repeat counted once more, the way the state rule does. They go in `red_points_low`, `red_points_high` and `blue_points_worked_out`. `score`, `red_points` and `blue_points` stay empty, because those are for the district's own numbers.

## Values and how Klybite maps them

| Inspection type | Klybite `inspection_type` |
| --- | --- |
| Inspection, Routine Inspection | `routine` |
| Follow-Up Inspection, also "On-Site" and "Off Site" | `follow_up` |
| Pre-Operation/Assessment | `pre_opening` |
| Investigation | `complaint` |
| After Corrections, Epidemiology, Plan Reviews, Consulation/Encounter (their spelling) | `other` |

| Result | Klybite `result_normalized` |
| --- | --- |
| Compliant, Passed | `pass` |
| Follow Up Inspection Scheduled, Follow-Up Required | `fail` |

Every permit has the same type, so every place is `other`. An unlisted value shows up under `unknown_values` in the run's quality notes.

## Keys

- **Place:** the permit number.
- **Inspection:** the permit number and the inspection's number.
- **Violation:** the inspection and the item number. The code set is `us-id-inspection-report`.

## Tests

`tests/test_accela_permits.py` and `tests/test_accela_permits_db.py` build their own pages and reports with made-up places. Never commit a real report, they name people.
