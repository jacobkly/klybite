# Whitman County

Food inspection scores from Whitman County Public Health. Checked live on Dec 31, 2026.

| | |
| --- | --- |
| County page | [Whitman County food inspection scores](https://whitmancountypublichealth.org/environmental-health/food-safety/inspections-inspection-scores/whitman-county-food-inspection-scores) |
| Source | That one page. It holds every place and inspection |
| License | None stated. The footer says all rights reserved. So there's no bulk export of this county |
| Terms | No rule about automated requests or reuse on the site |
| robots.txt | Allows the page |
| Coverage | 2008 to Nov 30, 2026, though most places have one to three inspections |
| Size | 190 places, 482 inspections, 1.9 MB |

One request, once a week. `small.py` and `run_small` do everything but read the page.

## The page

| Part | Where | Notes |
| --- | --- | --- |
| Place | `<article class="establishment">` | |
| Place ID | `data-entry` on its button | A number, one per place |
| Name | `p.h5` | |
| Where | `p.sm` | Nearly always just "Pullman, WA". Four places have a street too |
| Kind | `p.xs` | Food Establishment, Mobile Unit, Approved Kitchen or nothing |
| Inspections | A row each in the place's table | Seven cells: date, type, total, red, blue, violations, notes |
| Violation | A red or blue `<span>` | `6 — 10 points — Adequate handwashing facilities`. A few leave out the points |

The three score cells repeat their column's name for phones. We check it, so a moved column fails the pull instead of mixing up the scores. The page ends with a second copy of everything for printing, which we skip.

There's no inspection ID, risk level, coordinates or rating.

## Points

Points are published for the inspection and for each violation. We show both as they are. They agree on all but 6 of the 292 inspections since 2024, and the rest count in `totals_disagree`. A blank red or blue score is 0 when the other one is the whole total.

## Values and how Klybite maps them

| Inspection type | Klybite `inspection_type` |
| --- | --- |
| Routine Inspection | `routine` |
| First Re-Inspection, Second Re-Inspection, Follow-Up Inspection | `follow_up` |
| Pre-Operational | `pre_opening` |
| Complaint | `complaint` |
| Every 12 Months, Every 12-18 Months, Every 6-12 Months | `other`. It says how often a place is due and not what the visit was for |

There's no field for the result. Some notes hold one in a fixed sentence, and only these sentences are read and shown. The rest of a note can be about a person, so it's never published.

| Sentence | Klybite `result_normalized` |
| --- | --- |
| This is a passed inspection, Compliance met, Approved to open | `pass` |
| Placed on a compliance schedule, A re-inspection will occur within 30 days | `conditional` |
| This is a failed inspection | `fail` |
| Permit suspended for imminent health hazard, Closed until required equipment repairs are made | `closed` |

An unlisted value still loads, as `other` or `unknown`, and shows up under `unknown_values` in the run's quality notes.

The street of a Mobile Unit is left out, since it's often somebody's home.

## Keys

- **Place:** the county's own ID.
- **Inspection:** the place and the day. A second one that day ends in `|2`, with a routine one always first.
- **Violation:** the item number, `06`, and `06-2` if it's listed twice.

## Tests

`tests/test_whitman.py` and `tests/test_whitman_db.py` make up their own places and page.
