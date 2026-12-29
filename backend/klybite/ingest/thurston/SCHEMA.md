# Food safety look-up: Thurston County

Food inspections from Thurston County Public Health and Social Services. Checked live on Dec 28, 2026.

| | |
| --- | --- |
| Page | [Food Safety Look Up](https://www.thurstoncountywa.gov/departments/public-health-and-social-services/environmental-health/food-safety/food-safety-look-up), one HTML page with every record on it |
| License | None stated. So there's no bulk export of this county |
| Terms | The county's [website disclaimer](https://www.thurstoncountywa.gov/website-use-disclaimer) gives no warranty and says nothing about reuse |
| robots.txt | Allows this page. It blocks `/search`, `/media` and `/media-info`, which we don't use |
| Coverage | The heading says "Last 30 Days". On Dec 28 it went back to Sep 2 |
| Size | 350 inspections in 348 tables, about 100 KB compressed |

**Records leave the page and don't come back.** One request a week is enough, but about 4 missed weeks lose inspections for good. The whole page is saved under the raw directory before anything is checked, so a pull that fails can still be read later.

## Shape

Each place is a line of text with a table under it. The page is pasted from a word processor, so the markup changes from one table to the next and only the text is used (`page.py`). A table can have more than one row.

| Column | Notes |
| --- | --- |
| `Permit Type` | Typed by hand. Mostly `Food Service Establishment`. Sometimes the counter in a store, `Deli` or `Food Service Establishment (Orient Express)` |
| `Inspection Date` | `12/22/26` or `9/30/2026`. Sometimes blank or mistyped, `12/22/826` |
| `Red Points`, `Blue Points`, `Total Points` | Sometimes they don't add up |
| `Deficiencies` | `#21 Proper cold holding temperatures #34 ...`, the items on the state form. Blank or "No violations observed" when there are none |
| `Inspection Notes` | Free text that can name people. Raw copy only. Never in a table, a log, an error or a test page |

There's no ID, inspection type, result, grade, closure or risk level.

## Places

The key is built from the line above the table (`place.py`):

```
Costco #64 Bakery-5500 Littlerock Rd, Tumwater
costco 64|5500|littlerock rd||bakery
name     |house|street     |unit|counter
```

The same key is the same place. The public ID comes from the key, so **how a key is built can't change once places are published**. The city isn't part of it, because it's often missing.

Two spellings give two places. Each pull prints pairs that look alike in `similar_names`, and a person answers them in `matches.toml`. The next pull puts the places together, and the old public ID leads to the one that stays. Do it before the county goes public if you can.

## Mapping

| Field | From |
| --- | --- |
| `source_inspection_id` | The place's key and the date |
| `inspection_type` | Always `routine`. That's our reading, so `native_inspection_type` is empty |
| `score`, `red_points`, `blue_points` | As published. All empty when they don't add up |
| Violation points | From the state form, only when the items explain both the red and the blue number exactly |
| `locality`, `postal_code` | Empty when the line doesn't have them |
| `native_attributes` | `heading`, the line as published, and `program_identifier`, the counter |

Re-inspections are only mentioned in the notes, so they aren't turned into inspections.

## Checks

The pull stops, and nothing of it is stored, when the columns change, there are no tables or fewer than 40 inspections, more than 5% of rows can't be read, or the newest date is more than 21 days old.

One record is skipped when it has no usable date (`undated` lists them), or when two records disagree about the same place and day.

`source.full_list` is false, so a place that isn't on the page keeps its status. It only means it wasn't inspected lately.

## Not shown yet

With about one inspection per place, nearly every place would say NEW. So the source isn't `active` and `run --all` leaves it out (`BY_NAME_ONLY` in `run.py`). Run it by name, against a database that isn't public: **the map, search and place pages don't check `active`, so places loaded into the public database would show.**

On Dec 28, 2026 the page gave 347 places and 347 inspections. 3 had no usable date, 6 had points that don't add up or none, and 10 had points their items don't explain.
