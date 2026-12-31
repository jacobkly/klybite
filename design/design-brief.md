# Klybite design brief

Living document. Single source of truth for the visual design. Updated after every discovery round with Jacob.

**Agreed and locked by Jacob on 2026-11-19.** Visual directions start once the backend and data are more concrete. Changes from here go in the decisions log. Where the log and a section disagree, the log wins.

Status key: **empty** (not discussed yet), **draft** (discussed, not signed off), **proposed** (agent default filled in, Jacob hasn't reacted yet), **agreed** (Jacob signed off).

Already locked before discovery (not reopened unless Jacob does): web first on Next.js, mobile first then tablet, desktop and ultrawide, MapLibre GL JS with OpenFreeMap tiles, both ratings always shown with the official one a tap or less away, free fonts and services only, no screens that need cuisine, photos, hours, prices or menus.

---

## 1. Feel

Status: agreed (2026-11-19)

- Words: **calm, trustworthy, quick, spacious, friendly ("bubbly")**. Personal and fun, not corporate.
- Never feels like: cluttered or congested, a government website, mass-produced and commercial (Jacob's examples: Yelp and IMDb pages), childish or gamified (Duolingo), loud and colorful.
- "Bubbly" means soft, rounded and friendly, closer to Airbnb but less commercial. Minimal, not colorful.
- Style family: **iOS and macOS glassmorphism, used as a highlight.** The core of the app is clean and solid. Glass goes on the parts people touch most and the moments that should feel special: the home screen, the nav bar, search and key actions.
- **Fast first.** Performance beats effects on phones and computers. Jacob's iPhone 13 already struggles with heavy sites. No glass blurring a live map on mobile.
- Avoid looking like a typical AI-made website.
- The main job is the rating. Finding food spots is a side feature, not the headline.
- Few main features: map, search, a bit more, and preferences later. Each one should be easy to reach and not crowded.

## 2. References

Status: agreed (2026-11-19)

Jacob is browsing 21st.dev (community React and shadcn component gallery) for more. Image files live in `design/references/` in the main checkout (gitignored). Each one is logged here so the notes survive.

| # | Reference | What Jacob likes | What he'd change |
| --- | --- | --- | --- |
| R1 | iOS look in general | Windowed surfaces, rounded corners, transparency, the glassy look | (to dig into) |
| R2 | Airbnb | How they do it overall. Clean, spacious, friendly | (to dig into) |
| R3 | Redfin | How search and the map work together | (to dig into) |
| R4 | Supabase dashboard (shadcn/ui) | Clean, minimal UI. Jacob notes shadcn itself may not apply here | (to dig into) |
| R5 | YouTube | Spacious, simple | (to dig into) |
| R6 | Yelp, Restaurants mega menu (`yelp-category-menu.png`) | A grid of categories, each with a simple line icon and a short label. Ratings and search on Yelp are decent | Yelp pages overall feel congested and mass-produced. Klybite has no cuisine data, so categories would have to come from place type and feeds instead |
| R7 | Dark agency hero (`dark-agency-hero.png`) | Near-black page, big tight sans headline, white solid pill button next to a dark ghost pill, dark rounded cards with hairline borders, small pill tags | Round 8: Jacob isn't sure if this was the unrelated one. Treat it as a weak reference and don't lean on it |
| R8 | Glass finance dashboard (`glass-finance-dashboard.webp`) | **The glassmorphism look he means.** Frosted dark panels over a blurred photo, big clear numbers, line icons in rounded squares, roomy rows, floating pill tab bar at the bottom | Reads a bit "AI-ish" and the content is wrong for us. Wants the look, made minimal for Klybite |
| R9 | Clean sign-in (`clean-sign-in.webp`) | "Just clean UI." Big light headline, generous space, thin outlined rounded inputs, very little on screen | (none given) |
| R10 | Glass pill nav (`glass-pill-nav.png`) | Floating light pill nav, line icon plus label, active item is its own glass bubble with a soft iridescent edge | (none given) |
| R11 | Shoe product hero (`shoe-product-hero.webp`) | "Pretty cool." Warm dark-brown radial glow, a giant faded display word behind the hero object, three columns (story, hero, specs), small-caps label and value rows, round selectors | Jacob wasn't sure what Klybite could take from it. Agent's read: a place-page hero with a giant faded tier letter behind the name, and tidy label and value rows (Official, Last inspected, Trend). The dark brown and product-ad feel don't fit |
| R12 | Coffee menu list (`coffee-menu-list.png`) | "So simple, but kind of cool." Warm beige monochrome, a plain big-type list where the selected item lifts into a soft raised card, one hero card with a soft shadow | (none given). Agent's read: the lift-on-select pattern for search results and nearby lists, and a warm off-white as a possible light background |

## 3. Map

Status: agreed (2026-11-19)

Locked: MapLibre GL JS, OpenFreeMap tiles (Liberty, Positron, Bright, or a custom style on their vector tiles). "© OpenStreetMap" always visible.

- **Base style (round 7, option C):** mostly quiet, with soft tints. A custom style on OpenFreeMap vector tiles, started from Positron's calm grays, with a soft green for parks and a soft blue for water. Roads are light, not loud.
- Light and dark: the map follows the app's mode. Jacob worries that dark basemaps are usually less refined than light ones. Light ships first, so a custom dark map style gets tested when dark mode is built.
- Phone home background: a **static map image**, not a live map. Cheaper and faster. Tapping goes to the real map.
- **How busy:** no POI icons or business labels from the basemap at all. OpenStreetMap's own restaurant icons would fight with our pins. No building outlines below street level zoom. Pins are the only "things" on the map.
- **Labels:** neighborhood and city names when zoomed out. Street names appear from about street level zoom. Major road names stay muted gray. Labels always sit under the pins.

## 4. Pins and clusters

Status: agreed (2026-11-19)

Data to design for: ~9–12k pins in King County. Tiers A, B, C, D, NEW, UNRATED. 74% of rated places are A. Stacked addresses (Lumen Field has 88 permits). Closure flag. Food trucks often have no pin.

- **Hierarchy by tier (round 4, option B).** A pins are small and calm. B, C and D are bigger and stand out, so the map shows the places worth a second look. A must still look good, not dull.
- **Shape and size:** plain dots when zoomed far out (A about 8 px, B to D about 12 px). From about neighborhood zoom the dots become letter badges (A about 22 px, B to D about 28 px) in the same Klybite shape as the rating badge everywhere else. NEW and UNRATED are small hollow neutral dots, quieter than A. The exact shape (circle, rounded square, squircle) gets tried in the directions.
- Tier encoding (never color alone): the letter is always there once zoomed in. Size adds a second signal. Zoomed-out dots rely on size plus color, and the letter is one tap away.
- Clusters (round 5): tapping a cluster zooms the map in until its places split apart. If they can't split (same address), it opens a list instead: a sheet on phone, a side panel on desktop. The list can show as rows or cards. Default look is a neutral bubble with a count. A "has a C or D inside" hint gets tried in the directions, not decided yet.
- Stacked pins at one address: same as an unsplittable cluster. Tap opens the list of every permit there (Lumen Field's 88).
- **Selected state:** the pin grows a little (about 1.2x), gets a white ring and a soft shadow, and moves to the top of the stack. Other pins stay as they are. On phone the map pans so the pin sits above the sheet.
- **Closed recently (round 7):** the strongest warning on the map. Jacob: "this is like something really bad." A distinct marker that's never small or calm: a dark red badge with a closed mark, always drawn on top of other pins and never hidden inside a cluster count without a hint. Uses flag `1` from the pin row. Permanently closed places (flag `2`) stay hidden by default.
- **Old inspection on pins: no (round 8).** The age flag lives on cards and the place page only. Pins stay clean.

## 5. Rating visuals

Status: agreed (2026-11-19)

Data to design for: Klybite tier, official King County label (Excellent, Good, Okay, Needs To Improve, Not Rated, Rating Not Available), percentile, trend, confidence, override reason. Real case: The Latona is Klybite B, officially Good, percentile 13, improving.

Round 3 notes:

- **The Klybite rating is the hero.** One big, quick signal, and the official rating sits as a quieter line under it (option A).
- It must look and work the same everywhere: pins, lists, place page and share page.
- It should be understood by anyone at a glance, and ideally feel unique to Klybite.
- **Letters**, not words like "Great" or "Fair", and not a score out of 100 (too statistical and commercial).
- Later jurisdictions with pass/fail ratings will need a short explanation next to the rating.
- **A to D confirmed (round 4)**, plus NEW and UNRATED. Matches the engine. No F.
- The letter gets its own Klybite look so nobody mistakes it for an official letter grade (NYC and others post their own).

Details:

- **Klybite tier:** one badge component in four sizes (pin, list row, card, place-page hero). The letter sits in the Klybite shape with the tier color. A small "Klybite" label sits next to it on cards and pages so it's always clear whose rating it is. On the place page the hero can borrow R11: a giant faded letter behind the name.
- **Official rating:** a quieter text line under the badge, using King County's own words exactly: "Officially Good · King County". Never restyled into a letter. A small King County style face icon is out (it's their mark, not ours). Tap or hover opens the official record link.
- **The two together:** badge first, official line second, always in that order. When they differ, a small "Why different?" link explains in one tap. Both treatments from round 6 stay in play for Jacob to pick later (section 12).
- **Percentile:** a plain sentence, not a number on its own: "Cleaner than 13% of places in King County." Hidden when it's null (NEW and UNRATED). Shown on cards and the place page, not on pins. The exact wording needs checking against the methodology (it ranks inspections, not places).
- **Trend:** a small arrow plus a word: "Improving", "Steady", "Slipping". Hidden for not_enough_data. Never color alone.
- **Confidence:** a small line on the place page: "Based on 3 inspections in the last 2 years." No meter or stars.
- **Override reason:** a recent closure gets the closure banner (section 12). Repeat follow-ups get a short note: "Needed several follow-up visits recently."
- **NEW (round 8):** a neutral badge, not a letter, plus the official rating, the latest inspection result and the age flag when it applies. No made-up tier ("hide, don't guess"). Jacob's must-have: **it has to be clear that NEW is about inspections, not about the place being new.** So the badge never says just "New" in the UI. It says "Not enough recent inspections", and the place page adds how long King County has had it on record when the data allows ("On King County's records since 2014"). King County's data has no opening date, so the earliest inspection on record is the closest thing. It needs a small data addition (section 14). Without it, the line is simply left out.
- **Age flag (round 8):** an orange flag with plain time: "Last inspected 1 year 6 months ago". Shows on any place, not only NEW, once the last inspection is **more than 12 months old**. **Cards and the place page only, not on map pins.** Jacob's reasoning: if King County's rating rests on old inspections, that's worth a warning, and it's part of why Klybite has its own rating.

## 6. Color

Status: agreed (2026-11-19)

- Direction so far: simple. Mostly neutral, with color used as highlights.
- **Palette:** a **pure white** background (round 8, not the warm off-white from R12), near-black text, two or three grays, one accent color for links and the active nav item. The accent gets chosen in the directions. Glass surfaces are a white tint with blur on desktop and home only.
- Tier colors: **muted, calm tones** that fit the glass look, or mostly monochrome where only C and D get a warm warning color. Jacob wants to see both before choosing, so the directions should show them side by side.
- **Warning colors:** orange for "old inspection" (a caution, not a danger), a deep red for closures (the strongest signal in the app). Neither is reused for anything decorative.
- **Severity colors:** critical violations use a muted red with a filled icon and the word "Critical". Minor ones use a muted blue with an outline icon and the word "Minor". The red and blue nod to King County's own red and blue points.
- Light and dark mode: **light first (round 6).** White is the main theme and ships first. Dark mode comes later as a very dark gray, not pure black, and will follow the system setting. Theme tokens get defined for both now so adding dark later is cheap.
- **Contrast targets:** WCAG AA. Text at least 4.5:1, large text and icons at least 3:1. Pins need at least 3:1 against every map tint, which the white ring helps with.

## 7. Typography

Status: agreed (2026-11-19)

Locked: free fonts only (Google Fonts or OFL).

- Feel: **clean and neutral, close to Apple's system font** (round 5). The friendliness comes from shape, space and copy, not from a rounded or quirky typeface. Jacob's other apps are bubbly, and he wants this one cleaner.
- **Typefaces:** Inter (OFL), self-hosted as one variable file. It's close to Apple's San Francisco, looks the same on iPhone, Android and Windows, and has tabular numbers for dates and counts. The fallback is the system stack. The directions can also show the pure system stack (SF on Apple, Segoe on Windows) since it costs nothing to load. The wordmark may use a different free display face, tried in the directions.
- **Scale (phone first, iOS-like):** 12 caption, 13 footnote, 15 secondary, 17 body, 20 section title, 24 page title, 32 place name, 44 and up for the hero tier letter. Desktop bumps titles one step. Weights: 400 body, 500 labels, 600 titles, 700 tier letters.

## 8. Motion

Status: agreed (2026-11-19)

- Must have: the map feels super smooth. Polish in the small interactions matters (for example hover actions on desktop).
- How much: **light, iOS-like (round 6).** Sheets have a soft spring, a pin grows a little when selected, and clusters ease apart when they split. Nothing that costs frame rate on a phone.
- **Where (durations):**
  - Sheets: spring, settles in about 350 ms. Snap points at peek, 70% and full.
  - Pin select: grow and ring, 150 ms.
  - Cluster split: map zoom about 500 ms, pins fade in over 200 ms.
  - Desktop hover card: fades in after a short 100 ms hover delay, 120 ms fade.
  - List to pin hover link on desktop: the matching pin lifts instantly, no animation needed.
  - Page and view switches (split, map only, place only): 250 ms slide or cross-fade.
  - Only transform and opacity animate. No animated blur.
- **Reduced motion:** springs become a quick fade, the map jumps instead of flying, and nothing moves on its own.

## 9. Layouts per screen

Status: agreed (2026-11-19)

Screens from the data contract. Each needs phone, tablet, desktop and ultrawide. Agreed as the starting layout. The directions can still adjust details.

| Screen | Phone | Tablet | Desktop | Ultrawide |
| --- | --- | --- | --- | --- |
| S1 Map (home) | Search-first home over a static map image. Big search box, filter button beside it, place-type menu under it, glass pill nav at the bottom. One tap opens the live map | Same home layout, wider. Live map opens full screen with a floating search bar | Live map fills the window. Floating glass search bar top left with filter chips under it. Results list in a left panel when searching | Same as desktop. Map, results panel and the split place view fit side by side |
| S2 Pin preview | No small card. Tap opens the place sheet at 70% | Sheet at about 50% height, or a side card in landscape | Small floating card next to the pin on click, light preview on hover | Same as desktop |
| S3 Search | Full-screen search with results ranked by distance. Results lift into a soft card on press (R12) | Same, results in a side panel over the map in landscape | Results panel on the left, linked to the map. Hover a row and its pin lifts. "Search this area" button when the map moves | Same, panel stays open |
| S4 Filters | Filter button opens a bottom sheet with counts on every option | Bottom sheet or side panel | Top chips for the main filters (tier, type, recently inspected) plus a "More filters" panel with counts | Same as desktop |
| S5 Place page | 70% sheet first, swipe up to the full page. Nearby food at the bottom | Full page, two columns | Full page, rich and dense in two columns. In split view a condensed one-column version sits beside the map | Split view by default on 1080p and wider: map on one side, condensed place on the other. Map only, place only and split controls |
| S6 Inspection detail | Full page pushed from the place page | Same, or a panel on the right of the place page | Expands inline on the place page or opens a side panel | Same as desktop |
| S7 Chain page | List of locations with a chain summary at the top | List plus small map | List on the left, map of all locations on the right | Same, roomier |
| S8 Area page | Area summary, tier mix, best rated list | Same in two columns | Summary and list on the left, map of the area on the right | Same |
| S9 Discover / feeds | Reached from the place-type menu on home. One feed per screen as a list | Same in two columns | Tabs or a section per feed with a map beside it | Same |
| S10 About, methodology, sources | Simple reading page | Same, narrow reading column | Same, narrow reading column centered | Same |
| S11 Report a problem | Sheet with a short form | Sheet or dialog | Dialog | Dialog |
| S12 Share page | Lightweight page with the badge, official line, last inspected and a button to open the app | Same | Same, centered card | Same |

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

Round 7 notes:

- **Filters.** Phone: a filter button next to search opens a sheet with counts. Desktop depends on how many filters there are. Jacob wants a lot of them, and the backend decides what's possible. Default: a few top chips plus a "More filters" panel, so the bar never gets crowded.

Round 9 notes (sign-off):

- **Directions button.** Once someone sees the inspection is fine, they should be one tap from getting there. A "Directions" button hands off to the user's own maps app. No maps inside Klybite. The contract already gives `links.apple_maps` and `links.google_maps` on every place.
  - **Where it shows:** the phone place sheet at 70% (visible without scrolling), the full place page in an action row under the rating (Directions, Share, Official record), the desktop hover card, and the share page.
  - **iPhone:** tap opens a small sheet with Apple Maps and Google Maps, since plenty of iPhone users use Google Maps. The choice is remembered on the device only.
  - **Android:** goes straight to Google Maps, which lets the phone pick the user's maps app.
  - **Desktop:** opens Google Maps in a new tab. Macs also get Apple Maps as an option in a small menu.
  - **No location for the place:** food trucks and places without coordinates (Tan Dinh Deli) don't show the button. The address stays visible and copyable.
  - Straight-line distance shows next to it when the user shares their location. No travel times in the MVP (PRD).

Summary:

- **Where search lives:** the center of the phone home, a floating bar on the live map, top left on desktop.
- **Where filters live:** a button beside search on phone (opens a sheet). Chips plus "More filters" on desktop.
- **Place view, sheet or full page:** phone uses a 70% sheet that becomes the full page. Desktop uses a hover card, then the full page, or a split view on wide screens.

## 10. States

Status: agreed (2026-11-19)

- **Loading:** gray skeleton shapes in the same layout as the real content. No spinners on content. The map shows the basemap first and pins fade in when the snapshot lands.
- **Empty results:** a short line and one way forward. "No places match these filters." with a "Clear filters" button. Search: "Nothing found for 'latona'. Try a street or a ZIP code."
- **Errors:** offline shows a small banner and keeps whatever is already loaded. A missing place (404) gets a friendly page with search. Too many requests (429) says "Klybite is busy right now. Try again in a minute." and retries quietly.
- **No location:** the map starts on Seattle (47.6062, -122.3321). Distances are hidden and search ranks by relevance. A small "Use my location" button stays available. Location never leaves the phone.
- **Stale data:** a calm banner, not an error. Uses `stale` from `/v1/jurisdictions`. Copy in section 12.
- **Place with no rating (NEW, Not Rated):** neutral badge with "Not enough recent inspections", the official rating, the latest inspection result, the age flag if it's over 12 months, and "On King County's records since" when available. See section 5.
- **Place with no pin:** food trucks and places without coordinates (Tan Dinh Deli has none) show in search and lists with a small "No map location" note. Their page swaps the mini map for the address or "Mobile food truck".
- **Closed recently:** the closure banner sits at the top of the place page, above everything else. Lists and cards show a red "Closed" tag.

## 11. Accessibility

Status: agreed (2026-11-19)

Jacob accepted these defaults in round 7.

- **Contrast:** WCAG AA in light and dark. Text 4.5:1, large text and icons 3:1, pins 3:1 against the map.
- **Screen reader labels for pins and ratings:** every pin and badge reads as a sentence, for example "The Latona by Greenlake. Klybite B. Officially Good." Closures and the age flag are read out too. Clusters read their count.
- **Dynamic text size:** layouts use rem units and survive 200% text size without clipping. The tier letter scales with it.
- **Tap targets:** at least 44 by 44 px, including small pins (the hit area is bigger than the dot).
- **Keyboard on desktop:** everything works without a mouse. Tab through the search, chips, results and cards. Arrow keys move through results and pan the map. Enter opens, Escape closes. Visible focus rings.
- **Never color alone:** tier always has its letter, severity has a word and icon, trend has an arrow and word.
- **Reduced motion** is respected (section 8).

## 12. Copy tone

Status: agreed (2026-11-19)

Locked: plain, friendly, human. Short sentences. No em dashes or semicolons in app text. Never oversell a rating. Always point to the official record.

Example strings (round 7):

- **NEW:** "Not enough recent inspections for a Klybite rating yet." Then: "Last inspected May 21, 2025. Officially Okay." (Tsui Sushi Bar). One tap explains: "This doesn't mean the place is new. King County hasn't done enough routine inspections here lately for us to rate it." With the data: "On King County's records since 2014."
- **Age flag:** "Last inspected 1 year 6 months ago." Short form for cards: "1.5 years since last inspection."
- **Ratings disagree (two options, Jacob decides later):**
  - Short: "Klybite looks at more than one inspection, so the ratings can differ."
  - Specific: "King County rates this place Good. Klybite gives it an A because its last 3 routine inspections were clean."
- **Recent closure (Jacob: very serious, strongest treatment):** "Closed by the health department on Nov 18, 2026." Then: "Check the official record before you go." (HMART Grocery Deli)
- **Stale data (Jacob: OK):** "King County hasn't updated in a few days. Ratings may be behind."
- **Plain English not approved yet (round 7):** show what the code tells us instead of "coming soon". The official violation text, the code, critical or minor, and the points: "Critical · 25 points · Code 1200". A short note: "A plain-language explanation is on the way." If the data gains a violation category, a one-line human-written blurb per category can sit there too (section 14).
- **Repeat follow-ups:** "Needed several follow-up visits recently."
- **Official record link:** "See the official record on King County's site."
- **Directions:** button label "Directions". iPhone sheet title "Open in", with "Apple Maps" and "Google Maps".

## 13. Brand

Status: agreed (2026-11-19)

- Name treatment: **wordmark only for now (round 6).** "Klybite" set nicely in type. It should look different from Klyvi's treatment.
- Logo and icon: Jacob will design the logo and icon himself later. Not part of this discovery.
- Tie to Klyvi and the "Kly" family: **none**. Separate apps, nothing shared. Klyvi has no logo or colors to borrow. Klybite stands on its own.

## 14. Open questions and decisions log

Status: agreed (2026-11-19)

### Open questions

- Ratings-differ copy: short or specific. Jacob decides later, both get mocked.
- Tier colors: muted vs monochrome with warm warnings. Decide by seeing both in the directions.
- Cluster "has a C or D inside" hint: tried in the directions.
- Risk: this glass style is very common right now and can look generic. Klybite's own character should come from the map, pins and rating visuals.

### Parked ideas (not designed for)

- **Combine inspection ratings with user review stars** (Jacob, round 4). For example, 5 stars plus an A means a great pick. Parked because review data is a non-government source. It breaks the project's government-data-only default and its license terms are a problem: Google and Yelp terms generally forbid storing or mixing their data. It also crosses the PRD non-goal of no user reviews. It would need Jacob's explicit approval and a license check, and it's a backend question first. No design work until then.

### Data gaps for the root agent

Confirmed by Jacob in round 8. He hands these to the root agent.

- **Local context around a place.** The contract has the 5 nearest places and ZIP-level stats. To show "this place is an A but most places within a few blocks are C or D", a tier mix within a fixed radius (for example 500 m) would read better than a ZIP average.
- **Violation category.** The PRD schema has `violation_code.category`, but the contract's violations don't expose it. A category (for example temperature, handwashing, pests) would let the UI group violations and show a short human-written blurb before AI explanations exist.
- **On record since.** The earliest inspection date on file for each place (for example `first_inspection_date` on PlaceSummary or the place response). Used to say "On King County's records since 2014" so NEW doesn't read as a brand new place. The inspections endpoint is paged, so the frontend can't cheaply find this itself. King County's data has no opening date, and the legacy dataset starts in 2006, so this is "earliest on record", not "opened".
- Not needed: inspection age on pins. Jacob chose cards and place page only, and `last_inspection_date` is already on PlaceSummary.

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
| 2026-11-19 | Map is mostly quiet with soft tints, street names when zoomed in (option C) | 3 |
| 2026-11-19 | Filters: button and sheet with counts on phone, chips plus "More filters" on desktop | 9 |
| 2026-11-19 | Old inspections get an orange age flag with plain time since the last inspection | 5 |
| 2026-11-19 | Closures get the strongest warning treatment in the app | 4, 12 |
| 2026-11-19 | Violations without plain English show code, severity and points, not just "coming soon" | 12 |
| 2026-11-19 | Accessibility defaults accepted (AA, sentence labels, 44 px targets, text scaling, keyboard) | 11 |
| 2026-11-19 | Both ratings-differ copy options get mocked. Jacob picks later | 12 |
| 2026-11-19 | NEW gets a neutral badge, no made-up tier, and copy that says it's about inspections, not a new place | 5, 12 |
| 2026-11-19 | Age flag after 12 months, on cards and the place page only, not on pins | 4, 5 |
| 2026-11-19 | Pure white background, not warm off-white | 6 |
| 2026-11-19 | Data gaps (local context, violation category, on record since) go to the root agent via Jacob | 14 |
| 2026-11-19 | R7 is a weak reference, not leaned on | 2 |
| 2026-11-19 | Directions button hands off to Apple Maps or Google Maps on phone and desktop | 9, 12 |
| 2026-11-19 | Brief agreed and locked. Directions wait until the backend and data are more concrete | all |
| 2026-12-16 | A place the county stops listing comes off the map, lists and search. Its page stays, with a calm gray note under any closure banner, and without Directions or the map views | 9, 12 |
| 2026-12-16 | With a second county loaded, copy about a place takes the county's name from the data instead of saying King County. Where a county publishes no official rating, the official line is left out and the link to the official record stays | 5, 12 |
| 2026-12-24 | The look is **the window sign**: a rating reads like a sign hung in a shop window, with the whole A to D scale and the place's letter large. Picked by Jacob from two built directions (see "The look" below) | 1, 5 |
| 2026-12-24 | No glass anywhere. Floating chrome is solid white with a soft shadow. Replaces every glass line in sections 1, 6 and 9 | 1, 6, 9 |
| 2026-12-24 | Overpass (OFL, drawn from US road signs) for headings, the wordmark and rating letters. Inter stays for everything else | 7 |
| 2026-12-24 | New tier colors: green A, lime B, orange C, red D, gray for no letter. Each has its own text color and a test checks the contrast. Closures are black, so they can't be mistaken for a D | 4, 5, 6 |
| 2026-12-24 | NEW and UNRATED show a dash on a gray tile, not a hollow dot | 4, 5 |
| 2026-12-24 | Each letter comes with a few plain words, and the sign says which numbers and rule gave it. The words are drafts until Jacob approves them | 5, 12 |
| 2026-12-24 | No percentile on cards or the place page. It read like a score out of 100 | 5 |
| 2026-12-24 | Clusters become rings that show the mix of ratings inside, with the count in the middle. A map key explains them | 4 |
| 2026-12-24 | The place page has three parts: the rating, what inspectors found, and what's nearby. One nearby list instead of three | 9 |
| 2026-12-24 | Phone home shows real places (just inspected, closed recently) and a short row of buttons instead of six icon cards | 9 |
| 2026-12-24 | `/` is the window home at every width: a drawn shop window whose sign flips between real places, search, then real lists. The live map stays at `/map`, one tap away. Replaces "Desktop `/` becomes the live map" | 9 |
| 2026-12-24 | Bigger text: 17 px body, 16 px secondary, 13 px only for sources and small print. Space and soft panels separate things, not thin lines | 7, 9 |
| 2026-12-24 | Base UI (free, MIT) is allowed for new dialogs, menus and popovers. Still CSS Modules, no Tailwind and no styled component kit | 9, 11 |
| 2026-12-28 | The icon is a little shop with a bite out of it, Jacob's pick from ten. It has no letter, since the name is next to it almost everywhere. Dropped: a plain K, a fork, a plate pin, a colored awning, a hanging sign with a K | 6, 13 |
| 2026-12-28 | Every page has the same content width. Only the map is full width | 9 |
| 2026-12-28 | Search and the map are one page at `/map`: results on the left, the map on the right, and a Map/List button on phones. `/search` redirects there. Replaces the separate search screen S3 | 9 |
| 2026-12-28 | Discover is a page to read: four small shops that lead to its parts, closures with a map beside them, improvements, new inspections, the big chains and every city. It has no search. An awning is a rating's color, ink for closures, or blue and gray for things that aren't a rating | 6, 9 |
| 2026-12-28 | More of the home page's shop on other pages. A chain or a feed has its name on a shop's black band over an awning, a city or a ZIP has a plain street sign, and About hangs the four letters in a shop window. The home shop gets a painted line around its name, the mark on its door, two bushes and a pavement. Place pages and the report keep their plain header, since the sign is the hero there | 6, 9 |
| 2026-12-28 | The site has two sides. Someone checking one place gets the answer first and simply. Someone curious gets the numbers after it, told as a story. Discover starts that: 100 little signs for how a county's rated places do, then bars from zero for what inspectors mark most. Every picture has its numbers in words beside it. Keep stories short and simple, one or two pictures each | 6, 9 |
| 2026-12-28 | The shared content width grows with the window, from 76rem to 110rem, so a 1080p screen and an ultrawide both feel filled. Lines of text keep their own limit | 9 |
| 2026-12-28 | Text starts at the same left edge down the whole page. A full-width gray part is a band across the window, not a card that pushes its text in. Cards are for things that sit in a column or a grid | 6, 9 |
| 2026-12-28 | On a desktop the map key is a card at the bottom left of the map with a black top, open when there's room. It closes to its top on smaller desktops, beside an open place, or by hand. Phones and tablets keep the button | 4 |
| 2026-12-28 | Every page but the live map ends in a gray footer band with About, Contact, Privacy and Terms. The sources on the home page stay above it | 9 |
| 2026-12-28 | Privacy and Terms are plain pages in the app's own words, with the short version first. They're laid out like About | 9 |
| 2026-12-28 | People write by email, with a button for asking for a county and one for a problem. No form for now, since a form needs spam handling and a place to keep messages | 9 |
| 2026-12-28 | The site doesn't link to the code or mention it. The About page has every rule behind a letter, so nobody needs the repo to check one | 9 |
| 2026-12-28 | A store whose counters each have a health permit shows once in a list, with a ring of its letters instead of a letter of its own. It opens in place to show each counter by name. On the map its pins share one ring, and the card goes by the store's name | 9 |
| 2026-12-28 | A counter's page has the counter's name under the store's, and a list of the other counters. Eight show, and the rest open below | 9 |
| 2026-12-29 | The desktop's search column is narrower, 352 to 416 px, so the map gets more room. Every map zooms out far enough to show the whole state | 9 |
| 2026-12-29 | The map draws a line around every county we cover, with its name just inside. Picking a county in the filters moves the map there and shades everything else | 4 |
| 2026-12-29 | Zoomed out, closures fold into the rings with a small ✕ on the ring, so they don't cover the numbers. From zoom 13 each one has its own "Closed" sign again | 4 |
| 2026-12-29 | County borders can be turned off with a switch in the map key. They start on, and the device remembers "off". A county picked in the filters is still outlined and shaded around, since that's the filter's answer | 4 |
| 2026-12-30 | Map, Split and Full page stay at the top right of a wide map while a place's card is open, in the same spot as in the split. The zoom buttons move under them | 6, S5 |
| 2026-12-31 | Picking a place zooms the map in on it, to street level. It never zooms out, and changing the view keeps the map where it is | 4, S5 |
| 2026-12-31 | A county we're still working on gets a dashed dark red border, with its name and "In progress" inside it and a line in the map key. It follows the county borders switch. Darker than the red of a D, and never without the words | 4 |

---

## The look (2026-12-24)

**The one question:** would this work as a real sign in a shop window? If a new part of the app wouldn't, it's too fussy, too small or too clever.

**How it was chosen.** Two directions were built as working pages with real data.

- **A, the window sign (picked).** The rating is an object: a sign with the whole scale on it, hung in a drawn shop window on the home page and at the top of a place page.
- **B, the map first (partly used).** The map fills the screen and a place opens on top of it. The app keeps B's way of opening a place without leaving the map.

**Tried and dropped:** glass surfaces, "better than 46%" lines, a giant faded letter behind the name, six icon tiles on the home screen, "explanation is on the way" notes.

---

## Appendix: UI patterns worth borrowing

Jacob asked in round 1 for research on what makes map and search apps feel great. These are the concrete patterns the directions will try. None are decided.

- **Sheet detents (Apple Maps, Google Maps).** A sheet with fixed resting heights (peek, middle, full) that you can fling between. It feels good because it always lands somewhere sensible and the map stays usable behind it. Klybite uses this for the phone place sheet (70% then full).
- **List and map hover sync (Airbnb, Redfin).** Hovering a result on desktop lifts its pin, and hovering a pin highlights its row. It makes a long list and a busy map feel like one thing.
- **Hover card on the map (Redfin).** A small card on hover with the key facts, click for the full page. It matches Jacob's desktop floating card.
- **"Search this area" (Airbnb, Google Maps).** When the map moves, results don't jump on their own. A button appears and the user decides. Calm and predictable.
- **Pins grow, they don't change shape (Airbnb).** The selected pin scales up and flips to a solid style, so your eye finds it without a new symbol to learn.
- **Collapse labels by zoom (Apple Maps).** Show fewer, bigger things when zoomed out and add detail as you zoom in. Matches the dot to letter plan.
- **Instant feel (all of the above).** Respond on press, not on release. Keep what's already on screen while new data loads. Skeletons, not spinners. Cache the pin snapshot and reuse it.
- **One primary action per view (iOS).** Each screen has one obvious next step. The rest stays quieter.
