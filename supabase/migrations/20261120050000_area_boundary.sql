-- Area boundaries: county, city, census designated place, ZIP code (ZCTA) and
-- neighborhood outlines, so a search for "Federal Way" can highlight its border and
-- the map can shade areas. Government sources only: Census TIGERweb and city GIS
-- offices. Loaded on demand by `klybite-ingest boundaries`, not by the daily run.
create table area_boundary (
  id uuid primary key default gen_random_uuid(),
  jurisdiction_id uuid not null references jurisdiction (id),
  kind text not null check (kind in ('county', 'city', 'cdp', 'zip', 'neighborhood')),
  key text not null,                        -- 'federal-way', '98003', 'king', 'fremont'
  name text not null,                       -- 'Federal Way'
  district text,                            -- a neighborhood's larger district, 'Ballard'
  source text not null,                     -- 'census-tiger', 'seattle-gis'
  source_url text not null,                 -- the layer it came from
  source_id text not null,                  -- Census GEOID, or the source's own name
  vintage text not null,                    -- 'ACS2025', 'TAB2020'
  attribution_text text not null,
  geom geometry(MultiPolygon, 4326) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (jurisdiction_id, kind, key)
);
alter table area_boundary enable row level security;
create trigger area_boundary_set_updated_at before update on area_boundary
  for each row execute function set_updated_at();
create index area_boundary_geom_idx on area_boundary using gist (geom);

-- Point in area lookups (neighborhood and city stats, the hex grid) work on geometry.
create index establishment_geom_geometry_idx on establishment using gist ((geom::geometry));
