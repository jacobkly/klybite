# Methodology

How Klybite turns public inspection records into the ratings and numbers you see. Every rule here is also in code, and the code is the final word. If this page and the code ever disagree, that's a bug. Please open an issue.

## The official result comes first

Klybite never changes a health department's result. Every inspection keeps its official score, result and grade exactly as published, and every page shows them next to anything Klybite works out. When we reproduce an official grade from the raw inspections, it's only a check on our data. It never replaces the published grade.

## Klybite tier (method `kly-wa-v3`)

The tier is one letter, A to D, so places can be compared on one scale. Code: `backend/klybite/ratings/kly_wa.py`. The parameters are also stored in the `rating_method` row, so every stored rating points at the exact method that made it.

### Which inspections count

1. Take the place's **routine** inspections with a score from the **last 24 months**. Follow-ups, complaints and consultations don't count toward the average.
2. **One day counts once.** When a place has two or more on the same day, the one with the most red points counts and the others don't. All of them still show on the place page.
3. If there are **fewer than 2**, the place is **NEW**. Not enough to say.
4. Otherwise take the newest few, based on the place's risk level from the health department:

| Risk level | King County name | Snohomish County name | Inspections used |
| --- | --- | --- | --- |
| High | Risk III (scratch cooking) | High risk | 4 |
| Medium | Risk II (assembly) | Medium risk | 2 |
| Low | Risk I (grab and go) | Low risk | 2 |
| Unknown | none published | none published | 3 |

**A failed inspection without points holds the letter back.** Sometimes the health department failed or closed a place at a routine inspection and we don't have its points. If that inspection is recent enough to be one of the newest few, an average without it would look better than the place did. So the place gets no letter (`UNRATED`, with `missing_points` as the reason). It still counts as one of the 2 inspections a place needs, and the official result still shows. The letter comes back once we have the points, or once enough newer inspections push that one out.

This rule needs the department to say an inspection failed. One without points that passed, or that has no published result, is only left out.

Thurston County doesn't publish a risk level, so its places use the Unknown row. It doesn't publish a type of inspection either, so **we count every Thurston inspection as routine**. The county's page says it does routine inspections of all food places, and return visits only turn up in inspectors' notes. The type is our reading and not the county's label, and the API leaves the county's own label empty. The county only posts its latest inspections, so most of its places have one and no letter yet. The site says so on each of them.

Pierce County isn't on Klybite yet, but its rules are set. It names a risk level for only a few kinds of permit, like "Mobile Food Unit - High Risk". Every other place will use the Unknown row.

Kitsap County doesn't publish a risk level, so its places use the Unknown row. Its "probation" inspections are extra visits after a bad one, so we count them as follow-ups.

Mason County isn't on Klybite yet, but its rules are set. It publishes a risk level of High, Moderate or Low, and Moderate uses the Medium row.

Yakima, Whitman and Spokane counties aren't on Klybite yet either. They publish no risk level, so their places use the Unknown row.

### The metric

The metric is the **average red (critical) points** over those inspections. Red items are the ones most likely to make someone sick. Blue (minor) items don't count toward the tier, but they're always shown on the place page.

| Tier | Average red points |
| --- | --- |
| A | 0 to 5 |
| B | over 5, up to 15 |
| C | over 15, up to 35 |
| D | over 35 |

### Red points where a county only publishes a total

Washington counties use the same state inspection form, and the form sets the severity and points of every item. Snohomish County publishes the violations and the total score but not the points for each one. So we take the points from the form and check them against the score:

- If they add up exactly, we use them.
- Two items, hot holding and cold holding, carry more or fewer points depending on how far off the temperature was. The score tells us which.
- If nothing adds up, the red points stay empty and that inspection doesn't go into the average. It still shows on the place page with its official score.

Pierce County prints the points in a PDF report. We only use a report when its violations, its totals and the county's website agree. If they don't, the inspection shows without points and doesn't go into the average. If the county failed the place that day, there's no letter either.

Kitsap County publishes a score out of 100 and describes each violation in its own short wording. We match each wording to its item on the state form, where four points take one off the score. The points count only when they add up to the published score. We show the score as published.

Mason County prints the points, and a red and a blue total, in a PDF report. We use them only when the violations add up to both totals and the report agrees with the county's website.

Yakima County types the red points and the total into a comment, like "25/30", followed by the violations. We use the numbers as published. A few are typed in another order, and we only read those when the violations add up to them exactly. "No violations observed" with nothing listed counts as 0. Without numbers there are no points.

Whitman County publishes red, blue and total points. We use them as published. A blank red or blue score counts as 0 only when the other one is the whole total.

### Red points where a county publishes none

Spokane County lists the violations but no points and no score. The state form sets what every item costs, so we add the red points up ourselves. Two items, hot holding and cold holding, are worth more or fewer points depending on how far off the temperature was, and without a score nothing tells us which.

So we work out the lowest and the highest red points an inspection can have, and rate the place both ways:

- Both give the same letter: that's the letter. The average only shows when both averages are the same too.
- They give different letters: the place gets no letter (`UNRATED`, with `unclear_points` as the reason).

These points are ours and not the county's. The API leaves the county's own score and points empty, and nothing can check our sum the way a published score does. A county we do this for gets no average red points in its strictness profile, unless every inspection's points are certain.

### Overrides

- **Recent closure.** If the health department closed the place in the last 90 days, the tier is **D** (`recent_closure`), even when we don't have the points from that inspection. Snohomish, Thurston, Mason, Yakima and Spokane counties don't publish closures, so this can't apply there. Whitman County only mentions one in its notes, and we read it when it's in the county's usual sentence.
- **Repeat follow-ups.** If a counted inspection was followed by **2 or more follow-up inspections within 90 days**, the tier is capped at **C** (`repeat_followups`). Needing several return visits to fix a problem is a signal on its own. Thurston County doesn't list follow-ups, so this can't apply there either.

The override that applied is stored with the rating and returned by the API.

### Confidence

**High** when we had all the inspections the risk level asks for and we know the risk level. **Medium** otherwise. For example, a high risk place with only 3 routine inspections in 24 months is rated on 3 and marked medium.

### Trend

We rate the place again as of 12 months ago and compare the two averages.

- Average red points down by 5 or more: **improving**
- Up by 5 or more: **declining**
- Otherwise: **steady**
- No rating then or now: **not enough data**

### Percentile

Among all rated places in the same jurisdiction, the percentile is the share whose average is the same or worse than this place's, from 0 to 100. Higher is better. 100 means nobody did better. Places without a letter get no percentile, and neither does a D from a closure we have no points for.

Only places the health department still lists are compared. One it has dropped keeps its tier and gets no percentile.

Ties share a percentile. Since many places have 0 red points, all of them get the same top percentile.

### Traceability

Each stored rating lists the inspection IDs it used, the method version, the metric, the override and the confidence. Re-running the pipeline on the same data gives the same ratings.

## Idaho (method `kly-id-v1`)

Idaho isn't on Klybite yet, but its rules are set. Code: `backend/klybite/ratings/kly_id.py`.

It's the same standard as Washington, in Idaho's units. Idaho doesn't use red and blue points. Its inspections get two scores instead, and both only count violations:

- **Risk factors.** The ones most likely to make someone sick, like Washington's red items.
- **Good retail practices.** Cleaning, repairs, storage and so on, like Washington's blue items.

The metric is the **average risk factor score**. Good retail practices don't count toward the tier, but they're always shown on the place page.

In Washington one red violation is typically 10 points, and about 11 on average across some 90,000 of them. So one risk factor weighs as much as 10 red points, and the limits are Washington's divided by 10:

| Tier | Average risk factors | The same in Washington's red points |
| --- | --- | --- |
| A | 0 to 0.5 | 0 to 5 |
| B | over 0.5, up to 1.5 | over 5, up to 15 |
| C | over 1.5, up to 3.5 | over 15, up to 35 |
| D | over 3.5 | over 35 |

The rest works like in Washington, with these differences:

- **36 months instead of 24.** Idaho only asks for one inspection a year.
- **The newest 3 inspections for every place.** None of the districts publishes a risk level, so every place uses the Unknown row.
- **Follow-ups only cap a place at C after an inspection above 3.** That's where [state rules](https://adminrules.idaho.gov/rules/current/16/160219.pdf) (IDAPA 16.02.19, section 841) make the district come back to a medium risk place. Under that, coming back is up to the district. Eastern Idaho does it for a single violation and Southeastern Idaho rarely does, and the same kitchen should get the same letter in both.
- **The trend changes at 0.5**, which is Washington's 5 points.

The two states still use different forms. A hot food problem can cost 25 points in Washington and a small one 5, while in Idaho each one counts as 1. Idaho also counts a repeat violation once more, and Washington doesn't. So a B in both states means about the same, not exactly the same.

**Southeastern and Eastern Idaho** publish both scores, and we use them as they are. **Central District Health** in Boise publishes its reports without scores. We count the violations on the report the way the state does. Those counts are ours, and the API leaves the district's own scores empty. Only reports from about August 2026 on can be read, so most places there start without a letter.

None of them publishes closures, so the closure rule can't apply.

## How the tier compares to King County's placard

King County posts its own placard (Excellent, Good, Okay, Needs To Improve). We show it exactly as published. We also reproduce it from the inspections to check our data (`backend/klybite/ratings/king_placard.py`):

- Risk III: average red points over the last 4 routine inspections. Excellent up to 3.75, Good up to 16.25, Okay above.
- Risk I and II: average over the last 2. Excellent at 0, Good up to 5, Okay above.
- No age limit on those inspections. Inspections from 2006 to 2020 come from the county's older dataset (see [data sources](data-sources.md#king-county-history-2006-to-2020)), so places that are rarely inspected can still be checked.
- Needs To Improve if the place was closed in the last 90 days.
- Unknown risk can't be reproduced.

Every run compares the reproduced placard with the published one, for the places the county still lists. If agreement falls below **90%**, the run is marked partial, which shows up on `/v1/status` so a maintainer can look before trusting it. On the November 2026 data, with history back to 2006, 99.1% of 10,453 comparable places matched.

The Klybite tier is not the placard, on purpose:

- It uses fixed cutoffs for every risk level, so a high risk kitchen and a coffee stand are on one scale.
- It only looks at the last 24 months. King County's placard has no age limit, so a place inspected rarely can carry an old placard. Klybite marks it NEW or rates it on fewer inspections instead.
- It adds the repeat follow-up cap.

So a place can be "Excellent" on the county's placard and "B" on Klybite. Both are shown, and the place page links to the official record.

## Derived numbers

These help explain a rating. None of them change it.

- **Nearby.** The closest open places with a location, by straight line distance.
- **Similar.** Places of the same establishment type within 1.5 km, and those that rate better.
- **Local mix.** Tier counts for open places within 500 m. The average is only shown with at least 5 rated places nearby.
- **Chains.** Places are grouped by brand from their names. Store numbers and filler like "inc" or "store" are dropped, so "SAFEWAY INC #494" and "Safeway Store 1966" are both "safeway". A brand needs 3 or more addresses (2 for a short curated list of known brands). Chains are per jurisdiction. The chain average and each location's percentile within the chain need at least 3 rated locations.
- **Stores.** Health departments often give each counter in a store its own permit, so one supermarket can be a deli, a bakery and a meat counter. Open permits in one jurisdiction with the same name at the same address (street line and ZIP) are one store. Lists show it once with its counters inside. Each counter keeps its own page, inspections and letter, and the store gets no letter of its own, because nobody inspected it as a whole. A chain counts stores as locations. A store stands in its chain where its lowest letter puts it, then by the average red points of its rated counters. The chain average is over permits.
- **Areas.** Cities, census places and neighborhoods count places whose pin is inside the outline. ZIP codes use the ZIP in the address, since a census ZIP outline only approximates a ZIP code. A city with no outline falls back to the city in the address. Each area says which basis it used. An area's average is hidden with fewer than 3 rated places. It's compared with the average of the county most of its places are in.
- **Common violations.** The most frequent violations in an area over the last 24 months, grouped into categories.
- **Closure counts.** Left out wherever a health department doesn't publish closures, since a count would miss some.
- **Strictness profile.** Per jurisdiction, over routine inspections in the last 24 months: average violations, average critical violations, average red points and the share with zero red points. Departments inspect and score differently, and this shows how.

## Violations and plain language

Each violation keeps the inspector's text and the official code text exactly as published. On top of that, Klybite maps each code to one of 11 categories (training, staff hygiene, food sources, temperature and so on) and writes a short plain-language title and explanation.

That text is written by Klybite, not the health department. Text drafted with a model is stored as a draft (`llm_draft`). A maintainer reviews it and marks it approved. The API only serves approved text by default, and always says whether text is approved or a draft.

The content lives in `backend/klybite/content/violations/`. To approve an item, change its `status` to `"approved"` and run `klybite-ingest violation-codes`, or wait for the next daily run.

## Coordinates

If the source has coordinates we use them. Otherwise we geocode the address with free government services, in this order:

1. King County address points. The point for that house number, so the pin sits on the building.
2. U.S. Census batch geocoder. Interpolated along the street.
3. King County parcel centroid. The middle of the parcel.

Outside King County only the Census is used, so pins there can sit a little way along the street, and more places have no pin.

Some counties leave the city and ZIP code off an address. The Census then searches the whole state and can pick a street with the same name far away. We only use its answer for those addresses if it lands inside the right county. If it doesn't, we ask again with each city in the county, and use the answer when every match is the same spot. If two towns have that address, the place has no pin.

Food trucks have no fixed location and are never put on the map. Every answer is cached, so a re-run only asks about new or changed addresses.

## Hide, don't guess

If something is missing we show nothing rather than filling it in. A place with no usable inspections is NEW. A place that failed an inspection we have no points for gets no letter, and neither does one whose points could add up to two different letters. An area with too few rated places shows no average. A violation code we don't know yet still shows its official text, just without a category.

## Changing the method

Any change to the rules or cutoffs is a new method version (for example `kly-wa-v4`). Old ratings keep the version that made them, and this page gets a changelog entry.

### Changelog

- `kly-id-v1` (December 2026): first version for Idaho.
- `kly-wa-v3`, added December 31, 2026: how to rate a county that publishes no points. It kept its version because it only covers counties that weren't rated before. No existing rating changed.
- `kly-wa-v3` (December 2026): no letter while a recent failed inspection has no points. Before, that inspection was left out and the place was rated on its other ones. No letter in King or Snohomish County changed.
- `kly-wa-v2` (December 2026): when a place has two or more routine inspections on the same day, only the worst one counts. Before, all of them counted, and which came first was up to chance.
- `kly-wa-v1` (November 2026): first version.
