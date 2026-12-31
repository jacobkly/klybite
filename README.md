<p align="center">
  <a href="https://klybite.com"><img src="documentation/images/shopfront.svg" alt="Klybite, drawn as a shopfront with the ratings A, B, C and D hanging in the window" width="840"></a>
</p>

<h2 align="center">Check a place before you eat</h2>

<p align="center">
  Restaurant health inspections on a map, easy to read and free for everyone. Starting with Washington counties.
</p>

<p align="center">
  <b><a href="https://klybite.com">klybite.com</a></b>
</p>

Health departments publish every restaurant inspection, but the results are hard to find and hard to read, and every county grades differently. Klybite collects those public records and puts them on one simple map, starting with Washington counties.

Look up a place on [the map](https://klybite.com/map), or see [recent closures and biggest improvements](https://klybite.com/discover).

<p align="center">
  <a href="https://klybite.com/map"><img src="documentation/images/map.webp" alt="The map of Seattle on a computer. Rings show how many places are close together and their mix of ratings." width="840"></a>
</p>

<p align="center">
  <img src="documentation/images/phones.webp" alt="Three phone screens. The home page, a restaurant's rating next to the county's own result, and the map." width="840">
</p>

<p align="center"><sub>Pictures from December 2026. Ratings change with every new inspection.</sub></p>

## What the letters mean

| | In short | Average red points |
| :-: | --- | --- |
| <img src="documentation/images/rating-a.svg" alt="A" width="36"> | Few problems lately | 0 to 5 |
| <img src="documentation/images/rating-b.svg" alt="B" width="36"> | Some problems lately | Over 5, up to 15 |
| <img src="documentation/images/rating-c.svg" alt="C" width="36"> | Many problems lately | Over 15, up to 35 |
| <img src="documentation/images/rating-d.svg" alt="D" width="36"> | Serious problems lately | Over 35 |

Red points are for the problems most likely to make someone sick. Washington counties all use the same state inspection form, so they mean the same thing in each one. The health department's own result is always shown next to the letter, exactly as published. The full formula is in the [methodology](documentation/methodology.md).

## Find your way around

| Folder | What's inside |
| --- | --- |
| [`frontend/`](frontend) | The website. Next.js, TypeScript and MapLibre. |
| [`backend/`](backend) | The API and the pipeline that collects the records. Python and FastAPI. |
| [`supabase/`](supabase/migrations) | Database migrations. Postgres with PostGIS. |
| [`design/`](design) | How Klybite looks and why. |
| [`documentation/`](documentation) | How it all works, in plain words. |

Good places to start reading:

- [How the ratings work](documentation/methodology.md)
- [Where the data comes from](documentation/data-sources.md)
- [The API, with sample answers](documentation/api/README.md)
- [Adding a county](documentation/adding-a-jurisdiction.md)

## Run it yourself

Just the website, with sample data. You only need Node.

```sh
cd frontend
npm install
cp .env.example .env.local   # then set both API addresses in it to: samples
npm run dev                  # http://localhost:3001
```

The API and database too. You need Docker and Node.

```sh
cp .env.example .env
docker compose up -d db
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose up --build    # http://localhost:8000/docs
```

## Data and license

Inspection records belong to the public and keep their health department's name on them. Each county's source is listed in [where the data comes from](documentation/data-sources.md). Klybite's own ratings are free to reuse under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with a link back to [klybite.com](https://klybite.com), and the code is [Apache 2.0](LICENSE).

Klybite isn't affiliated with any health department. If something looks off, trust the official record.
