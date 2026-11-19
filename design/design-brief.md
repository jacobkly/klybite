# Klybite design brief

Living document. Single source of truth for the visual design. Updated after every discovery round with Jacob.

Status key: **empty** (not discussed yet), **draft** (discussed, not signed off), **agreed** (Jacob signed off).

Already locked before discovery (not reopened unless Jacob does): web first on Next.js, mobile first then tablet, desktop and ultrawide, MapLibre GL JS with OpenFreeMap tiles, both ratings always shown with the official one a tap or less away, free fonts and services only, no screens that need cuisine, photos, hours, prices or menus.

---

## 1. Feel

Status: empty

- Words:
- Never feels like:

## 2. References

Status: empty

Image files live in `design/references/` in the main checkout (gitignored). Each one is logged here so the notes survive.

| # | Reference | What Jacob likes | What he'd change |
| --- | --- | --- | --- |

## 3. Map

Status: empty

Locked: MapLibre GL JS, OpenFreeMap tiles (Liberty, Positron, Bright, or a custom style on their vector tiles). "© OpenStreetMap" always visible.

- Base style:
- Light and dark:
- How busy:
- Labels:

## 4. Pins and clusters

Status: empty

Data to design for: ~9–12k pins in King County. Tiers A, B, C, D, NEW, UNRATED. 74% of rated places are A. Stacked addresses (Lumen Field has 88 permits). Closure flag. Food trucks often have no pin.

- Shape and size:
- Tier encoding (never color alone):
- Clusters:
- Stacked pins at one address:
- Selected state:
- Closed recently:

## 5. Rating visuals

Status: empty

Data to design for: Klybite tier, official King County label (Excellent, Good, Okay, Needs To Improve, Not Rated, Rating Not Available), percentile, trend, confidence, override reason. Real case: The Latona is Klybite B, officially Good, percentile 13, improving.

- Klybite tier:
- Official rating:
- The two together:
- Percentile:
- Trend:

## 6. Color

Status: empty

- Palette:
- Tier colors:
- Severity colors (critical, minor):
- Light and dark mode:
- Contrast targets:

## 7. Typography

Status: empty

Locked: free fonts only (Google Fonts or OFL).

- Feel:
- Typefaces:
- Scale:

## 8. Motion

Status: empty

- How much:
- Where (pins, sheets, clusters, transitions):
- Reduced motion:

## 9. Layouts per screen

Status: empty

Screens from the data contract. Each needs phone, tablet, desktop and ultrawide.

| Screen | Phone | Tablet | Desktop | Ultrawide |
| --- | --- | --- | --- | --- |
| S1 Map (home) | | | | |
| S2 Pin preview | | | | |
| S3 Search | | | | |
| S4 Filters | | | | |
| S5 Place page | | | | |
| S6 Inspection detail | | | | |
| S7 Chain page | | | | |
| S8 Area page | | | | |
| S9 Discover / feeds | | | | |
| S10 About, methodology, sources | | | | |
| S11 Report a problem | | | | |
| S12 Share page | | | | |

- Where search lives:
- Where filters live:
- Place view, sheet or full page:

## 10. States

Status: empty

- Loading:
- Empty results:
- Errors (offline, 404, 429):
- No location:
- Stale data:
- Place with no rating (NEW, Not Rated):
- Place with no pin:

## 11. Accessibility

Status: empty

- Contrast:
- Screen reader labels for pins and ratings:
- Dynamic text size:
- Tap targets:
- Keyboard on desktop:

## 12. Copy tone

Status: empty

Locked: plain, friendly, human. Short sentences. No em dashes or semicolons in app text. Never oversell a rating. Always point to the official record.

Example strings (to fill):

- NEW:
- Ratings disagree:
- Recent closure:
- Stale data:
- Plain English not approved yet:

## 13. Brand

Status: empty

- Name treatment:
- Logo and icon:
- Tie to Klyvi and the "Kly" family:

## 14. Open questions and decisions log

### Open questions

-

### Data gaps for the root agent

-

### Decisions log

| Date | Decision | Section |
| --- | --- | --- |
