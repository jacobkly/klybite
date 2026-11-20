# Klybite design brief

Living document. Single source of truth for the visual design. Updated after every discovery round with Jacob.

Status key: **empty** (not discussed yet), **draft** (discussed, not signed off), **agreed** (Jacob signed off).

Already locked before discovery (not reopened unless Jacob does): web first on Next.js, mobile first then tablet, desktop and ultrawide, MapLibre GL JS with OpenFreeMap tiles, both ratings always shown with the official one a tap or less away, free fonts and services only, no screens that need cuisine, photos, hours, prices or menus.

---

## 1. Feel

Status: draft (round 2)

- Words: **calm, trustworthy, quick, spacious, friendly ("bubbly")**. Personal and fun, not corporate.
- Never feels like: cluttered or congested, a government website, mass-produced and commercial (Jacob's examples: Yelp and IMDb pages), childish or gamified (Duolingo), loud and colorful.
- "Bubbly" means soft, rounded and friendly, closer to Airbnb but less commercial. Minimal, not colorful.
- Style family: **iOS and macOS glassmorphism, used as a highlight.** The core of the app is clean and solid. Glass goes on the parts people touch most and the moments that should feel special: the home screen, the nav bar, search and key actions.
- **Fast first.** Performance beats effects on phones and computers. Jacob's iPhone 13 already struggles with heavy sites. No glass blurring a live map on mobile.
- Avoid looking like a typical AI-made website.
- The main job is the rating. Finding food spots is a side feature, not the headline.
- Few main features: map, search, a bit more, and preferences later. Each one should be easy to reach and not crowded.

## 2. References

Status: draft (round 2)

Jacob is browsing 21st.dev (community React and shadcn component gallery) for more. Image files live in `design/references/` in the main checkout (gitignored). Each one is logged here so the notes survive.

| # | Reference | What Jacob likes | What he'd change |
| --- | --- | --- | --- |
| R1 | iOS look in general | Windowed surfaces, rounded corners, transparency, the glassy look | (to dig into) |
| R2 | Airbnb | How they do it overall. Clean, spacious, friendly | (to dig into) |
| R3 | Redfin | How search and the map work together | (to dig into) |
| R4 | Supabase dashboard (shadcn/ui) | Clean, minimal UI. Jacob notes shadcn itself may not apply here | (to dig into) |
| R5 | YouTube | Spacious, simple | (to dig into) |
| R6 | Yelp, Restaurants mega menu (`yelp-category-menu.png`) | A grid of categories, each with a simple line icon and a short label. Ratings and search on Yelp are decent | Yelp pages overall feel congested and mass-produced. Klybite has no cuisine data, so categories would have to come from place type and feeds instead |
| R7 | Dark agency hero (`dark-agency-hero.png`) | Near-black page, big tight sans headline, white solid pill button next to a dark ghost pill, dark rounded cards with hairline borders, small pill tags | Jacob may have meant this one as unrelated. Confirm |
| R8 | Glass finance dashboard (`glass-finance-dashboard.webp`) | **The glassmorphism look he means.** Frosted dark panels over a blurred photo, big clear numbers, line icons in rounded squares, roomy rows, floating pill tab bar at the bottom | Reads a bit "AI-ish" and the content is wrong for us. Wants the look, made minimal for Klybite |
| R9 | Clean sign-in (`clean-sign-in.webp`) | "Just clean UI." Big light headline, generous space, thin outlined rounded inputs, very little on screen | (none given) |
| R10 | Glass pill nav (`glass-pill-nav.png`) | Floating light pill nav, line icon plus label, active item is its own glass bubble with a soft iridescent edge | (none given) |

## 3. Map

Status: draft (round 3)

Locked: MapLibre GL JS, OpenFreeMap tiles (Liberty, Positron, Bright, or a custom style on their vector tiles). "© OpenStreetMap" always visible.

- Base style:
- Light and dark: the map follows the app's mode. Jacob worries that dark basemaps are usually less refined than light ones. Needs a test of OpenFreeMap's dark options against a custom dark style before deciding.
- Phone home background: a **static map image**, not a live map. Cheaper and faster. Tapping goes to the real map.
- How busy:
- Labels:

## 4. Pins and clusters

Status: draft (round 4)

Data to design for: ~9–12k pins in King County. Tiers A, B, C, D, NEW, UNRATED. 74% of rated places are A. Stacked addresses (Lumen Field has 88 permits). Closure flag. Food trucks often have no pin.

- **Hierarchy by tier (round 4, option B).** A pins are small and calm. B, C and D are bigger and stand out, so the map shows the places worth a second look. A must still look good, not dull.
- Recommended on top of that: plain dots when zoomed far out, letters appear as you zoom in (keeps it light and fast).
- Shape and size:
- Tier encoding (never color alone): the letter is always available. Size adds a second signal.
- Clusters (round 5): tapping a cluster zooms the map in until its places split apart. If they can't split (same address), it opens a list instead: a sheet on phone, a side panel on desktop. The list can show as rows or cards. Default look is a neutral bubble with a count. A "has a C or D inside" hint gets tried in the directions, not decided yet.
- Stacked pins at one address: same as an unsplittable cluster. Tap opens the list of every permit there (Lumen Field's 88).
- Selected state:
- Closed recently:

## 5. Rating visuals

Status: draft (round 3)

Data to design for: Klybite tier, official King County label (Excellent, Good, Okay, Needs To Improve, Not Rated, Rating Not Available), percentile, trend, confidence, override reason. Real case: The Latona is Klybite B, officially Good, percentile 13, improving.

Round 3 notes:

- **The Klybite rating is the hero.** One big, quick signal, and the official rating sits as a quieter line under it (option A).
- It must look and work the same everywhere: pins, lists, place page and share page.
- It should be understood by anyone at a glance, and ideally feel unique to Klybite.
- **Letters**, not words like "Great" or "Fair", and not a score out of 100 (too statistical and commercial).
- Later jurisdictions with pass/fail ratings will need a short explanation next to the rating.
- **A to D confirmed (round 4)**, plus NEW and UNRATED. Matches the engine. No F.
- The letter gets its own Klybite look so nobody mistakes it for an official letter grade (NYC and others post their own).

- Klybite tier:
- Official rating:
- The two together:
- Percentile:
- Trend:

## 6. Color

Status: draft (round 4)

- Direction so far: simple. Mostly neutral, with color used as highlights.
- Palette:
- Tier colors: **muted, calm tones** that fit the glass look, or mostly monochrome where only C and D get a warm warning color. Jacob wants to see both before choosing, so the directions should show them side by side.
- Severity colors (critical, minor):
- Light and dark mode: **light first (round 6).** White is the main theme and ships first. Dark mode comes later as a very dark gray, not pure black, and will follow the system setting. Theme tokens get defined for both now so adding dark later is cheap.
- Contrast targets:

## 7. Typography

Status: draft (round 5)

Locked: free fonts only (Google Fonts or OFL).

- Feel: **clean and neutral, close to Apple's system font** (round 5). The friendliness comes from shape, space and copy, not from a rounded or quirky typeface. Jacob's other apps are bubbly, and he wants this one cleaner.
- Typefaces:
- Scale:

## 8. Motion

Status: draft (round 6)

- Must have: the map feels super smooth. Polish in the small interactions matters (for example hover actions on desktop).
- How much: **light, iOS-like (round 6).** Sheets have a soft spring, a pin grows a little when selected, and clusters ease apart when they split. Nothing that costs frame rate on a phone.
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

Round 1 notes:

- **Search first.** The first thing most people do is search for the place they're looking at. Search should use their location when it has it.
- On a phone, assume they're nearby, so rank by distance. On a desktop, assume they're planning ahead, so search is more general.
- Discovery (finding good food spots) is a secondary use.

Round 2 notes:

- **Phone home is search first (option B).** A big search box in the middle, some options under it, a map in the background that isn't directly usable, and one tap to go to the real map and look around.
- Not the Apple Maps style half-sheet. Too much on a phone.
- A place-type menu (Restaurants, Food trucks, Bakeries, Markets, plus feeds like Recently inspected) is welcome as a way to go out and explore. No cuisine.
- Navigation is a floating glass pill bar (R8, R10).

Round 5 notes:

- **Phone, tap a pin:** a sheet slides up about 70% of the way with the place. Swipe it the rest of the way up for the full place page. No small card on phone. The map should move so the pin stays visible above the sheet.
- **Desktop, click a pin:** a small floating card next to the pin.

Round 6 notes:

- **There is always a full place page.** It's rich: lots of data, laid out nicely, no useless dead space but nothing cramped.
- **Split view on big screens.** When the window is wide enough (a 1080p monitor and up), the place opens as a split: map on one half, the place page (condensed) on the other. Controls let you go to place only, map only, or back to split. On smaller windows it just opens the full place page.
- **Location context matters on the place page.** If a place is rated A but everything around it is C and D, that's worth seeing. It could be a good place in a rough area, or it could be suspicious. The nearby and area blocks should make that story easy to read.
- The bottom of the place page shows food near that place.
- **Tap a cluster:** zoom in to split it. A list opens instead when it can't split (see section 4).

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

Status: draft (round 5)

- Name treatment: **wordmark only for now (round 6).** "Klybite" set nicely in type. It should look different from Klyvi's treatment.
- Logo and icon: Jacob will design the logo and icon himself later. Not part of this discovery.
- Tie to Klyvi and the "Kly" family: **none**. Separate apps, nothing shared. Klyvi has no logo or colors to borrow. Klybite stands on its own.

## 14. Open questions and decisions log

### Open questions

- Before directions: research what makes map and search UIs feel great (hover actions, sheet behavior, map motion) and bring concrete patterns to Jacob. He asked for this.
- Tier colors: muted vs monochrome with warm warnings. Decide by seeing both in the directions.
- Risk: this glass style is very common right now and can look generic. Klybite's own character should come from the map, pins and rating visuals.

### Parked ideas (not designed for)

- **Combine inspection ratings with user review stars** (Jacob, round 4). For example, 5 stars plus an A means a great pick. Parked because review data is a non-government source. It breaks the project's government-data-only default and its license terms are a problem: Google and Yelp terms generally forbid storing or mixing their data. It also crosses the PRD non-goal of no user reviews. It would need Jacob's explicit approval and a license check, and it's a backend question first. No design work until then.

### Data gaps for the root agent

- **Local context around a place (candidate).** The contract has the 5 nearest places and ZIP-level stats. To show "this place is an A but most places within a few blocks are C or D", a tier mix within a fixed radius (for example 500 m) would read better than a ZIP average. Confirm with Jacob before sending.

### Decisions log

| Date | Decision | Section |
| --- | --- | --- |
| 2026-11-19 | Feel words: calm, trustworthy, quick, spacious, friendly. Never cluttered, governmental or mass-produced | 1 |
| 2026-11-19 | Search is the primary entry point and is location-aware on phones | 9 |
| 2026-11-19 | The rating is the main job. Discovery is secondary | 1 |
| 2026-11-19 | Color stays simple, mostly neutral with highlights | 6 |
| 2026-11-19 | Phone home is search first with the map behind it and one tap to the full map | 9 |
| 2026-11-19 | Bubbly means soft and rounded like Airbnb, not Duolingo. Minimal, not colorful | 1 |
| 2026-11-19 | Glassmorphism for floating chrome (nav, buttons, search). Solid surfaces for content | 1 |
| 2026-11-19 | Place-type menu for exploring, no cuisine | 9 |
| 2026-11-19 | Glass only as a highlight (home, nav, search, key actions). Core UI is clean and solid | 1 |
| 2026-11-19 | Performance first on every device. No glass over a live map on mobile | 1 |
| 2026-11-19 | Phone home uses a static map image, not a live map | 3 |
| 2026-11-19 | Light and dark mode, follow the system. Dark is a very dark gray | 6 |
| 2026-11-19 | Klybite rating is the hero with the official rating as a quieter line under it | 5 |
| 2026-11-19 | Klybite rating uses letters, not words or a score out of 100 | 5 |
| 2026-11-19 | Reference images stay in `design/references/` on C: (small, gitignored) | 2 |
| 2026-11-19 | Scale is A to D plus NEW and UNRATED. No F | 5 |
| 2026-11-19 | Pins: A small and calm, B to D bigger and more visible | 4 |
| 2026-11-19 | Tier colors are calm. Muted vs monochrome-with-warnings decided by seeing both | 6 |
| 2026-11-19 | Review-star blending parked pending approval and a license check | 14 |
| 2026-11-19 | Phone pin tap opens a 70% sheet, swipe up for the full page. No small card on phone | 9 |
| 2026-11-19 | Desktop pin click shows a small floating card | 9 |
| 2026-11-19 | Cluster tap zooms to split. Unsplittable stacks open a list (sheet on phone, panel on desktop) | 4 |
| 2026-11-19 | Type is clean and neutral, close to Apple's system font | 7 |
| 2026-11-19 | No visual tie to Klyvi | 13 |
| 2026-11-19 | Desktop always has a full place page. Wide screens get a split view with map-only, place-only and split controls | 9 |
| 2026-11-19 | Place page shows local context (how the place compares to what's around it) | 9 |
| 2026-11-19 | Light theme first, dark mode later | 6 |
| 2026-11-19 | Motion is light and iOS-like | 8 |
| 2026-11-19 | Wordmark only for now. Jacob designs the logo later | 13 |
