# Klybite web

Rules for the web app. The root [CLAUDE.md](../CLAUDE.md) still applies.

## Read first

- [design/design-brief.md](../design/design-brief.md) is the source of truth for look and behaviour. It's locked. Changes go in its decisions log, and the log wins over older text. Start with "The look".
- [PLAN.md](PLAN.md) has the routes, which endpoint feeds each screen, the defaults we picked and the known gaps.
- [documentation/api](../documentation/api/README.md) has the OpenAPI file and real sample responses.
- This Next.js version is newer than most training data. Check `node_modules/next/dist/docs/` before using a Next API you aren't sure about.

## Commands

```sh
npm install
npm run dev          # http://localhost:3001
npm run typecheck
npm run lint
npm test
npm run build
npm run types        # regenerate src/lib/api-types.ts from openapi.json
```

No API running? Set `KLYBITE_API_URL=samples` and `NEXT_PUBLIC_KLYBITE_API_URL=samples`. Only the sampled places have a page in that mode, like `/p/k7gvt5uz`.

## Style

- Test every new part with one question: would this work as a real sign in a shop window?
- Calm, spacious and rounded. White, black ink and soft gray panels. Color is for ratings, warnings and links. Closures are black.
- The Klybite rating is the hero: `Sign` on a place page, `Rating` on cards, `TierBadge` in rows. The official result is always with it, in the health department's own words.
- No glass or blur. Floating chrome is solid white with a soft shadow.
- Overpass for headings and rating letters, Inter for the rest. Separate things with space and panels, not thin lines.
- Colors, type, space and motion come from `src/styles/tokens.css`. Don't hardcode them in a component.
- Only transform and opacity animate. Respect reduced motion.
- Every screen has to work on phone, tablet, desktop and ultrawide. Tap targets are at least 44 px.
- Never use color alone. Tiers have letters, severity and trend have words.

## Code

- CSS Modules. No Tailwind, styled component kit or state library. New dialogs, menus and popovers use Base UI (`@base-ui/react`), which has no styles of its own.
- Shared copy lives in `src/lib/copy.ts`, and a test checks it for em dashes and semicolons.
- Send cookies only to `/v1/auth/*`. Public endpoints reject requests with credentials.
- A person's location never leaves their device.
