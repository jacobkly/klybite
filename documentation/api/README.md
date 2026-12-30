# API files for frontend work

Everything here is generated from the real API and real data: all of King County, and a set of 60 places in Snohomish County. You can build and test the web app with these files, without a running API.

| File | What it is |
| --- | --- |
| `openapi.json` | The full API description: every endpoint, parameter and response shape |
| `samples/index.json` | Every sample, with the URL it came from, its status code and its file |
| `samples/*.json` | Real responses, one file per URL |

The live API serves these docs too, at [api.klybite.com/docs](https://api.klybite.com/docs).

## What the samples cover

- Every map layer: all pins, the hex grid, and county, city, ZIP and neighborhood outlines
- A place page for each Klybite tier (A, B, C, D and New), plus its inspections, nearby and similar places
- A place we couldn't map, a food truck, a chain location and a place with a recent closure
- A counter inside a store with several permits. Lists show a store once, with its `counters` inside
- A place with no official rating (Snohomish County doesn't publish one) and a place the county no longer lists
- Search by name, search near a point, a search with no matches, and area search
- Feeds, facets, chains, one chain in detail, area stats, violation codes and source status
- The second page of an inspection list, from `next_cursor`
- Errors: not found (404), a bad parameter (422) and signed out (401)

Errors use the same shape everywhere: `type`, `title`, `status` and `detail`, plus `errors` on a 422.

Pins come as `fields` and `rows` to keep the file small. Zip them together on the client.

## Using them

Generate TypeScript types from the OpenAPI file, for example with [openapi-typescript](https://openapi-ts.dev/):

```sh
npx openapi-typescript documentation/api/openapi.json -o frontend/src/lib/api-types.ts
```

For a mock API, look up the path in `index.json` and return that file. A small fetch wrapper is enough:

```ts
import index from "../../documentation/api/samples/index.json";

const files = Object.fromEntries(index.samples.map((s) => [s.url, s.file]));

export async function mockFetch(url: string) {
  const file = files[url];
  if (!file) throw new Error(`No sample for ${url}`);
  const body = await import(`../../documentation/api/samples/${file}`);
  return { status: index.samples.find((s) => s.url === url)!.status, body };
}
```

When you want live data, run the API locally (see the main README) and point the app at `http://localhost:8000/v1`.

## How they differ from the live API

**Some coordinates are left out.** This repo is open, and King County GIS coordinates can be shared but not sold. So the samples follow the same rule as the bulk export.

- Places King County GIS placed use the Census coordinate for the same address instead. They can sit a few meters from where the live API puts them.
- Places only King County GIS could place have no location here and no pin. That's why the samples have about 11,100 pins and the live API has about 11,700.

The live API shows every coordinate as normal. Design for `location: null` either way, since food trucks and some places never get one.

**Snohomish County is only a sample.** Its 60 places are enough to build and test two counties side by side. Counts and averages for that county mean nothing here.

**Times are frozen.** Fields like `generated_at`, `checked_at` and the freshness in `status.json` are from the day the samples were made.

**Signing in isn't covered.** Auth needs a running API. Only send cookies to `/v1/auth/*`. Public endpoints allow any origin, so a fetch to them with `credentials: "include"` is blocked by the browser.

## Rebuilding them

From `backend/`, with `DATABASE_URL` pointing at a fully ingested database:

```sh
uv run klybite-ingest openapi
uv run klybite-ingest samples
```

The picks are the same on every run, so a rebuild only changes what the data changed. The samples command checks every file for the coordinates it left out and stops if it finds one. A test fails when `openapi.json` is out of date with the code.
