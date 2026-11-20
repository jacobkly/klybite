# Discovery plan: from agreed brief to frontend handoff

Status: agreed (2026-11-19). Phase 0 is done. Paused before Phase 1 until the backend is more concrete.

## Where things stand

- **The brief is agreed and locked** (2026-11-19). Every section is marked agreed.
- **Paused on purpose.** Jacob wants the directions built once the backend and data are more concrete, so the mockups use real API responses instead of examples that may change.
- **Waiting on the root agent:** the three data gaps in brief section 14 (local context, violation category, on record since). Jacob hands them over.

### When to resume

Start Phase 1 when most of these are true:

- The read API serves real responses for a place, nearby, search, pins, a chain, an area and the feeds.
- `display_name` (cleaned names) exists, or it's clear it won't for a while.
- The root agent has said yes, no or later to each data gap.
- Jacob says go.

### How to resume (for whoever picks this up)

1. Work in your own worktree on a `design/` branch, as `CLAUDE.local.md` says.
2. Read `design/design-brief.md` in full. It's the source of truth. Then this plan, then the latest `docs/frontend-data-contract.md` from the main checkout.
3. Diff the contract against what the brief assumes (fields named in sections 4, 5, 9, 10 and 14). Tell Jacob about anything that changed before designing.
4. Start at Task 1. Pull mock data from the live API if it's running, otherwise from the contract's examples.
5. After each brief edit, run `python design/render-review.py` so `design/design-brief.html` stays readable for Jacob.

## Overview

The interview rounds are done and the brief is agreed. This plan covers what's left of the design phase: sign-off, 2 or 3 contrasting directions, refining one, mockups for every screen, the theme spec and the handoff for the frontend build agent. No production code. Everything visual is throwaway static HTML and CSS in `design/directions/`.

## Decisions behind the plan

- **One shared data file for every mockup.** Real examples from the contract (The Latona, its nearby and similar places, Starbucks, ZIP 98115, the feeds, Tsui Sushi Bar as NEW, HMART as a closure, Tan Dinh Deli with no pin). Every direction uses the same data, so Jacob compares design, not content.
- **Live map in the mockups.** MapLibre and OpenFreeMap tiles loaded from a CDN, so pins, clusters and motion can be judged for real. The phone home uses a static map screenshot, as the brief says.
- **Same three screens per direction first.** Map, pin preview and place page, on phone and desktop. That's the minimum the handoff asks for, and it keeps each direction cheap enough to throw away.
- **Tier color variants inside each direction.** A toggle on each mockup switches between muted tier colors and monochrome with warm C and D warnings, so that open question gets settled by looking.
- **Directions differ on real axes.** How much glass, how loud the tiers are, and how the place page hero works. Not three shades of one idea. The actual directions get written when Phase 1 starts.
- **Every place mockup has the Directions button** (brief section 9, round 9), with the iPhone "Open in" sheet shown at least once.
- **Check on a real phone.** Mockups get served on the home network (`python -m http.server`) so Jacob can open them on his iPhone 13 and feel the speed.

## Task list

### Phase 0: Sign-off

#### Task 0: Jacob reviews and agrees the brief

**Description:** Jacob reads the brief in `design/design-brief.html`, marks each section as good or leaves a note, and sends the feedback back. The agent applies changes and marks sections agreed.

**Acceptance criteria:**

- [x] Every section in `design/design-brief.md` says "agreed"
- [x] Every note from the review is either applied or logged as an open question (the directions button was added in round 9)

**Verification:**

- [x] `grep "^Status:" design/design-brief.md` shows only "agreed"
- [x] Manual check: the HTML page is regenerated and matches

**Dependencies:** None

**Files likely touched:** `design/design-brief.md`, `design/design-brief.html`

**Estimated scope:** Small

### Checkpoint: brief agreed

- [x] Jacob says the brief is agreed in chat (2026-11-19)

### Phase 1: Directions

#### Task 1: Shared mock data and mockup shell

**Description:** One data file with every real example the mockups need, plus a plain shell that frames a mockup at phone (390 px) and desktop (1440 px) side by side, with the tier color toggle.

**Acceptance criteria:**

- [ ] Data matches the contract's example responses field for field (names stay as published, like "LATONA BY GREENLAKE, THE", next to a cleaned display name)
- [ ] Covers A, B, C, D, NEW, UNRATED, a closure, a stack at one address and a place with no pin
- [ ] Shell opens straight from disk, no build step

**Verification:**

- [ ] Manual check: open the shell in a browser, both frames render, the toggle switches colors

**Dependencies:** Task 0

**Files likely touched:** `design/directions/_data.js`, `design/directions/_shell.css`, `design/directions/index.html`

**Estimated scope:** Small

#### Task 2: Direction A, map, pin preview and place page

**Description:** The first direction across the three key screens, phone and desktop.

**Acceptance criteria:**

- [ ] Phone home, live map with real pins and clusters, phone place sheet at 70%, full place page
- [ ] Desktop map with hover card, full place page and the split view
- [ ] Every section of the brief it touches is visibly answered (rating hero, official line, age flag, closure)

**Verification:**

- [ ] Manual check on desktop and on Jacob's iPhone 13
- [ ] No text below AA contrast (checked with the browser's contrast tool)

**Dependencies:** Task 1

**Files likely touched:** `design/directions/a/index.html`, `design/directions/a/style.css`

**Estimated scope:** Medium

#### Task 3: Direction B, same screens

Same as Task 2 for the second direction. **Dependencies:** Task 1. **Files:** `design/directions/b/`. **Scope:** Medium.

#### Task 4: Direction C, same screens (optional)

Only if a third idea is genuinely different from A and B. Otherwise skipped and noted. **Dependencies:** Task 1. **Files:** `design/directions/c/`. **Scope:** Medium.

### Checkpoint: pick a direction

- [ ] Jacob picks one direction, or a mix with clear notes on what comes from where
- [ ] Muted vs monochrome tier colors decided
- [ ] Brief updated with the choice and committed

### Phase 2: Refine

#### Task 5: Refine the chosen direction

**Description:** Rounds with Jacob on the three key screens until they feel right. Pins, clusters and the rating badge first, since they're the centerpiece.

**Acceptance criteria:**

- [ ] Jacob signs off on map, pins, clusters, pin preview and place page
- [ ] Every change is logged in the brief's decisions log

**Verification:** Manual check by Jacob, phone and desktop

**Dependencies:** Checkpoint "pick a direction"

**Files likely touched:** `design/directions/final/`

**Estimated scope:** Medium per round

#### Task 6: Remaining screens at phone and desktop

**Description:** S3 search, S4 filters, S6 inspection detail, S7 chain, S8 area, S9 feeds, S10 about, S11 report a problem, S12 share page.

**Acceptance criteria:**

- [ ] Every contract screen has a phone and a desktop mockup with real data
- [ ] Each screen uses only fields the contract has, or a gap logged in the brief

**Verification:** Manual check, every screen reachable from `design/directions/final/index.html`

**Dependencies:** Task 5

**Files likely touched:** `design/directions/final/*.html`

**Estimated scope:** Medium (split into two passes if it grows)

#### Task 7: Tablet and ultrawide for key screens

**Description:** Map, pin preview, search and place page at tablet (about 820 px) and ultrawide (about 2560 px), including the split view.

**Acceptance criteria:**

- [ ] Four key screens at both sizes
- [ ] Ultrawide has no huge empty areas and no stretched text lines

**Verification:** Manual check at both widths

**Dependencies:** Task 5

**Estimated scope:** Small

#### Task 8: States

**Description:** Loading skeletons, empty results, offline, 404, busy (429), no location, stale banner, NEW, closure and no pin, on the screens where they appear.

**Acceptance criteria:**

- [ ] Every state in brief section 10 has a mockup
- [ ] All copy follows section 12 (no em dashes or semicolons)

**Verification:** Manual check, plus a search of the mockup text for "—" and ";"

**Dependencies:** Task 6

**Estimated scope:** Small

### Checkpoint: mockups done

- [ ] Jacob reviews the full set on phone and desktop
- [ ] Brief sections 3 to 12 updated to match the final mockups

### Phase 3: Handoff

#### Task 9: Theme spec

**Description:** The tokens the frontend turns into one theme file: color for light and dark, type scale, spacing, radii, shadows, motion durations and easing, tier and severity mappings.

**Acceptance criteria:**

- [ ] Every value used in the final mockups comes from the spec
- [ ] Light and dark both pass AA for text and pins
- [ ] Written into the brief as a theme section, plus a plain token list the build agent can copy

**Verification:** Contrast ratios listed next to each color pair

**Dependencies:** Task 8

**Estimated scope:** Small

#### Task 10: Frontend build handoff

**Description:** `docs/handoffs/frontend-build-agent.md`: what to build and in what order, which mockup each screen matches, the theme spec, contract endpoints per screen, accessibility targets, performance budget for the iPhone 13, and what's still open.

**Acceptance criteria:**

- [ ] Every screen S1 to S12 maps to a mockup and its endpoints
- [ ] Build order is phone first, map and place page before the rest
- [ ] Data gaps listed with whether the screen works without them

**Verification:** Jacob reads it and agrees

**Dependencies:** Task 9

**Files likely touched:** `docs/handoffs/frontend-build-agent.md` (gitignored, so not committed)

**Estimated scope:** Small

### Checkpoint: discovery done

- [ ] Brief fully agreed, one direction refined, every screen mocked
- [ ] Theme spec and frontend handoff written
- [ ] Data gaps handed to the root agent by Jacob

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| The glass look reads generic or "AI-made" | High | Character comes from the pins and rating badge. Glass stays on the nav, search and home only |
| Mockups feel fast on a PC and slow on the iPhone 13 | High | Test every direction on the phone before picking. No blur over the live map on mobile |
| OpenFreeMap tiles or the CDN are slow or down while reviewing | Low | Static map screenshots as a fallback |
| Refinement rounds drag on | Medium | Refine three key screens first, then do the rest in one pass |
| A design needs data that isn't in the contract | Medium | Log it as a gap and design so the screen still works without it |
| The frontend handoff lives in gitignored `docs/` | Low | Fine by the project's rules. The brief in `design/` holds every decision too |

## Open questions

- None blocking. Ratings-differ copy, tier colors and the cluster C or D hint get decided by looking at the directions.
