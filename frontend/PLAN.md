# Klybite web: build plan and handoff

Nov 25, 2026. This replaces the planned `docs/handoffs/frontend-build-agent.md`. Jacob chose on Nov 25 to skip the throwaway mockup directions and build the real app straight from the locked brief, so this file is both the build plan and the handoff for whoever picks the frontend up next.

## Read first

1. `design/design-brief.md`, the locked brief. Source of truth for look and behaviour.
2. `docs/frontend-data-contract.md` (v1.6 or later, private). Source of truth for data.
3. `documentation/api/README.md`, `openapi.json` and `samples/`.
4. `CLAUDE.md` (and `CLAUDE.local.md` if you have it).

## Ground rules

- Next.js App Router and TypeScript in `frontend/`. npm. Dev server on **port 3001**, since 3000 is often taken. Set `KLYBITE_WEB_URL` and `KLYBITE_WEB_ORIGINS` for the API to match.
- Lean. CSS Modules plus one token file (`src/styles/tokens.css`). No Tailwind, no component kit, no state library.
- MapLibre GL JS with OpenFreeMap vector tiles. No paid service, no key, no analytics.
- Public data is fetched without credentials. Cookies only ever go to `/v1/auth/*`. There's no sign-in UI yet because accounts don't own anything.
- Data source switch: `KLYBITE_API_URL` (server) and `NEXT_PUBLIC_KLYBITE_API_URL` (browser). Unset means the local API at `http://localhost:8000/v1`. The value `samples` serves `documentation/api/samples/` through a built-in mock route, for previews with no API.
- Show official results exactly as published, next to Klybite's. Hide, don't guess. Attribution on every data view. "© OpenStreetMap" always visible on the map.
- Copy: plain and short. No em dashes or semicolons in app text. A test checks the copy module.
- Tests: Vitest and Testing Library. Every formatter, URL builder and copy rule has a unit test. Fixtures come from `documentation/api/samples/`.

## Defaults for the brief's open questions

The brief left four things to "decide by seeing the directions". Without mockups these are the defaults. Each one lives in the token file or a single component, so changing it is cheap.

| Open question | Default | Where to change |
| --- | --- | --- |
| Tier colors, muted vs monochrome | Sign colors: green A, lime B, orange C, red D. NEW and UNRATED gray with a dash. `tokens.test.ts` checks the contrast | `src/styles/tokens.css` |
| Klybite shape | Rounded square, so it never reads as an official round placard | `TierBadge`, map pin images |
| Ratings-differ copy | The short line, plus the facts we have (routine inspections used, average red points) | `src/lib/copy.ts` |
| Cluster "has a C or D" hint | Each cluster is a ring in the tier colors, sized by the real mix inside. Zoomed out, a small ✕ on the ring says a recent closure is in it. From zoom 13 each closure has its own "Closed" sign on top | `src/components/map/layers.ts` |

## Build order

The first build. The window sign redesign (December 2026) replaced parts of F8, F9 and F12: home is the shop window at every width, the live map is `/map`, and search has its own map. The design brief's decisions log has the details.

Each task is a vertical slice with tests and its own commit.

| # | Task | Done when |
| --- | --- | --- |
| F1 | Scaffold: Next.js, TypeScript, ESLint, Vitest, port 3001, CI job | lint, typecheck, test and build pass locally |
| F2 | Data layer: types from OpenAPI, typed client, sample-backed mock route, problem+json errors | Client tests pass on sample fixtures. The mock route serves every URL in `index.json` |
| F3 | Theme and formatting: tokens, Inter, base styles, date, distance, age, name and percentile helpers, copy module | Formatter and copy tests pass |
| F4 | Rating components: tier badge in four sizes, official line, percentile, trend, confidence, NEW, age flag, closure banner, screen reader sentence | Component tests for every tier sample |
| F5 | Place page S5, server rendered: header, rating hero, action row, local context, history with violations and paging, nearby, similar, chain, area, source | All 10 sample places render. 404 page works |
| F6 | Directions: platform-aware links, iPhone "Open in" sheet, choice remembered on the device | URL and platform tests. No button without a location |
| F7 | Map S1 and S2: quiet basemap, pin snapshot, clusters, dots then letter badges, closures on top, selection, desktop hover card, stacked list | Pin parsing tests, manual check in a browser |
| F8 | Phone: search-first home over a static map, place sheet at 70% and full | Manual check at 390 px |
| F9 | Search S3 and filters S4 with counts, on the search screen and over the map. Home's Filters button (`/map?filters=open`) opens them over the map, and its type tiles open the map filtered | Search and filter logic tests |
| F10 | Share page S12 with Open Graph tags | Metadata test |
| F11 | Chain S7, area S8, feeds S9, about S10 (with a "forget my maps app" control for the iPhone Directions choice), report S11 (links to King County until corrections exist) | Each renders from samples |
| F12 | States and big screens: stale banner, offline, 429, skeletons, split view, tablet and ultrawide. Desktop `/` becomes the live map with the floating search bar (the brief's S1), with search results in a panel over the map | Manual check at four widths |

## Routes and endpoints

| Screen | Route | Endpoints |
| --- | --- | --- |
| S1 Home | `/` at every width | `/feeds`, `/jurisdictions`, `/pins` |
| S1 Map and S3 Search | `/map`, with `?q=` plus the filter params for a search. `view=list` opens the list on a phone, `view=map` the map. `/search` redirects here | `/pins`, `/jurisdictions`, `/boundaries` for the county lines, `/search` (50 results, no paging), `/areas?q=` |
| S2 Pin preview | inside `/map`. The phone sheet's full stop is `/p/{id}` | `/places/{id}/summary` (desktop card), `/places/{id}` (phone sheet) |
| S4 Filters | a sheet on `/map`. `filters=open` opens it on load | none, see below |
| S5 Place | `/p/{id}` | `/places/{id}`, `/inspections`, `/nearby`, `/areas/zip/{zip}` |
| S6 Inspection | inline on S5 | from S5 |
| S7 Chain | `/chains/{id}` | `/chains/{id}`, `/chains/{id}/places` (the map asks for up to 500 at once) |
| S8 Area | `/areas/{kind}/{key}` | `/areas/{kind}/{key}`, plus its boundary and `/pins` for the map |
| S9 Feeds | `/discover`, and one feed per page at `/discover/recently-inspected`, `/discover/recent-closures` and `/discover/biggest-improvements` | `/feeds`. Discover also uses `/areas/county/{key}` for its story, and `/chains`, `/boundaries` and `/facets` for its chains, cities and counts. Each can be missing on its own |
| S10 About | `/about` | `/jurisdictions` |
| S11 Report | `/p/{id}/report` | none yet, `POST /corrections` isn't built |
| Contact, Privacy, Terms | `/contact`, `/privacy`, `/terms` | none, the words are in `src/lib/legal.ts` |
| S12 Share | `/r/{id}`, plus its link preview picture at `/r/{id}/og.png` | `/places/{id}` |

### Filter params

Kept in the address of `/map`, so a filtered link can be shared or reloaded. Values repeat. OR inside a group, AND across groups.

- `tier`: `A`, `B`, `C`, `D`, `NEW`, `UNRATED`
- `official`: the official rank (`1` to `4` in King County) or `none`, which is every place in Snohomish County
- `type`: the API's place type, like `restaurant` or `grocery`
- `county`: the county's slug, like `us-wa-king`. The map moves to it and shades everything else
- `closed=1`: recent closures only. Map only, since search results don't carry a closure flag
- `within=6m` or `12m`: last inspected. Only counts during a search, since pins don't carry a date

Filtering and the counts beside each option run on the device, over the pins or the search results already loaded. `/facets` isn't used: its counts don't narrow as other filters are picked, and search results can't be filtered on the server. Each group's counts ignore that group's own picks, so you can see what adding one would show.

Distance sorting also runs on the device. Your location is never sent to the API.

### Link previews

`/r/{id}` and `/p/{id}` share one set of Open Graph and Twitter tags (`placeMetadata` in `src/lib/share.ts`) and one picture, drawn on request by `next/og`: the badge, name, Klybite line, official line and last inspected, with a red strip for a recent closure. Both point search engines at `/p/{id}`, and `/r/{id}` is `noindex`. The picture is cached for an hour. Share links use `NEXT_PUBLIC_SITE_URL`, not the API's `links.share`, so previews link to the deploy you're on.

## Known gaps

- `GET /v1/pins?bbox`, `/v1/methodology` and `POST /v1/corrections` aren't built. The map uses the snapshot, About explains the method itself and takes the version from `meta`. Report sends inspection problems to the county's own inspection search and Klybite problems to an email. Swap in the form once `POST /corrections` exists.
- No "permanently closed" status in the data yet. Flag `2` is hidden if it ever shows up.
- The server deploy (T32) hasn't started. Vercel previews use `samples`.
- Dark mode tokens exist but dark mode isn't styled or tested yet. Light ships first.
- Chains are per county. A chain in both has one page each (`/chains/{id}?county=us-wa-king`), linked to each other, and no combined page.
- Permits with the same name and address are one store. Lists, search and chains show it once with its counters inside, and each counter keeps its own page, letter and pin. A store has no letter of its own. The place counts on the map, areas and counties still count permits, so they match the pins.
- The "closures in the last 30 days" line on Discover is hidden while any loaded county doesn't publish closures. Snohomish doesn't. The closures list stays.
- No list by type. A type filter works on the map and inside search results, but there's no "every bakery" list. Home's type tiles open the map filtered instead.
- Food trucks have no pins, so they can't be filtered on the map. Home has no Food trucks tile until there's a list to send it to. They're still found by search.
- Pins have no city or inspection date, so "last inspected" is search only and the desktop map has no "recently inspected" chip.
- Search stops at 50 results with no next page. Past that, the screen asks for a street or ZIP.
- The web server renders pages from one IP, so the API's per-IP rate limit needs to exempt it once both are deployed. Otherwise busy hours turn into 429s for everyone.
- "Search this area" on the desktop map sends the map's center to the API, rounded to 3 decimals (about 100 m). It's where the map is, not where the person is, but it's still a location. The search screen keeps its promise that your own location never leaves the device. Drop the button if that line should cover the map too.
- The desktop search panel lists places only. Areas (cities, ZIPs) that search returns aren't shown there yet.
- When a desktop search finds nothing, the map keeps showing every pin behind the "no results" note.
- On a tablet, `/map?q=` puts the query in the search box but doesn't run it. Only a desktop searches on the map.
- The split view keeps the map's left edge when it opens, so search results on the right side of the map can end up under the place.
- With `samples`, only the sampled places have a page. Most pins open "We couldn't find that place" in the split or on `/p/{id}`. Only Tan Dinh Deli (`k7gvt5uz`) has a summary, so the map card for any other pin says its details aren't available.
- The link preview picture uses Geist Regular, the font `next/og` ships with, not Overpass. To match the app, add an Overpass TTF (OFL) to the repo and pass them as `fonts` in `src/app/r/[id]/og.png/route.tsx`.

## Maps beside a list

Chain, area and feed pages show a map next to the list from 64rem up. Chains also get a small one on tablets, as the brief asks. Phones never download it.

- `ListMaps.tsx` gets each page's places, and `LiveListMap.tsx` draws them. The start-up code in `live-map.ts`, the pins and the cards are shared with `/map`.
- A chain map shows every location with coordinates, not just the page of the list you're on. With `samples` that's the first 100.
- An area map shows the area's outline and the pins inside it. The page counts places by the city or ZIP in their address, so the two numbers can differ a little.
- Up to 40 places are letter badges. More than that are dots until you zoom in. They cluster past 400 places, or past 40 on a narrow map (`pinDetail` in `layers.ts`).
- MapLibre's stylesheet can load after ours in a production build. Any rule that overrides it needs a stronger selector, like `.frame .map`, so check map styling in `npm run build`, not only in dev.

## Home map picture

`public/home-map-landscape.webp` (1600×1000) is a still of the quiet basemap over downtown Seattle, WebP at 0.8. The page draws real letters on top from `/pins`, placed by the numbers in `src/components/home/home-data.ts`. The picture has no pins of its own, so it never goes stale. To redo it, render `quietStyle()` in a throwaway page with `canvasContextAttributes: { preserveDrawingBuffer: true }` and `pixelRatio` 1.25 at 1280×800, then save the canvas with `toBlob("image/webp", 0.8)`. Credit OpenFreeMap, OpenMapTiles and OpenStreetMap wherever it shows.

## Progress

Ticked as each task lands.

- [x] F1 Scaffold
- [x] F2 Data layer
- [x] F3 Theme and formatting
- [x] F4 Rating components
- [x] F5 Place page
- [x] F6 Directions
- [x] F7 Map
- [x] F8 Phone home and sheet
- [x] F9 Search and filters
- [x] F10 Share page
- [x] F11 Chain, area, feeds, about, report
- [x] F12 States and big screens
