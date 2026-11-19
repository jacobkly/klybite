-- Klybite core schema.
--
-- Jurisdiction-agnostic: a new county, state or country adds rows and an
-- adapter, never new columns. Plain Postgres 15+ with PostGIS and pg_trgm,
-- no vendor-only features, so it runs the same on local Docker, CI and Supabase.
--
-- Changes from the PRD data model (see docs/backend-plan.md):
--   F13  raw_record keeps hashes and a pointer into gzipped NDJSON in storage,
--        not the payload itself.
--   F12  klybite_rating gets a new as_of row only when the result changes.
--        One current row per place and method is enforced by an index.
--   +    klybite_rating.percentile, source.commercial_ok,
--        violation_code.code_set, establishment.display_name,
--        establishment_alias, native_rating keyed by origin.
--
-- Derived-data tables (brand, area, trend, jurisdiction_stats) come in their
-- own migrations with the tasks that fill them.
--
-- Row level security is on for every table with no policies, so only the
-- table owner and the service role can read or write. Public read access
-- will come through views added later.

create extension if not exists postgis;
create extension if not exists pg_trgm;

create or replace function set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Where inspections come from ----------------------------------------------

create table jurisdiction (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,                -- 'us-wa-king'
  name text not null,
  country_code char(2) not null,            -- ISO 3166-1
  subdivision_code text,                    -- ISO 3166-2, 'US-WA'
  admin_area text,                          -- 'King County'
  timezone text not null,                   -- IANA, 'America/Los_Angeles'
  default_locale text not null default 'en-US',
  boundary geography(MultiPolygon, 4326),
  website_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table jurisdiction enable row level security;

create table rating_system (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,                -- 'us-wa-king-placard'
  kind text not null check (kind in ('points_lower_better', 'points_higher_better',
    'letter', 'tier_label', 'numeric_scale', 'pass_fail', 'smiley', 'none')),
  scale_min numeric,
  scale_max numeric,
  labels jsonb not null default '[]',       -- [{value, label, description, rank}]
  description text,
  source_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table rating_system enable row level security;

create table source (
  id uuid primary key default gen_random_uuid(),
  jurisdiction_id uuid not null references jurisdiction (id),
  slug text unique not null,                -- 'us-wa-king-socrata-r878'
  adapter text not null,
  access_method text not null check (access_method in
    ('api', 'bulk_file', 'scrape_html', 'pdf', 'arcgis', 'manual')),
  base_url text not null,
  license text,
  attribution_text text not null,
  terms_url text,
  robots_note text,
  commercial_ok boolean not null default false,  -- license allows commercial reuse
  native_rating_system_id uuid references rating_system (id),
  capabilities jsonb not null default '{}', -- {"coordinates": false, "points": true}
  expected_update_interval interval not null default '7 days',
  active boolean not null default true,
  last_success_at timestamptz,
  last_source_data_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table source enable row level security;

create table source_run (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references source (id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'success', 'partial', 'failed')),
  code_version text not null,               -- git sha
  watermark_from text,
  watermark_to text,
  counts jsonb not null default '{}',
  quality jsonb not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table source_run enable row level security;
create index source_run_source_started_idx on source_run (source_id, started_at desc);

-- F13: the raw rows live as gzipped NDJSON in storage. This table keeps one
-- row per distinct version of a source record, with its hash and where to
-- find it, so every normalized row traces back to exactly what was fetched.
create table raw_record (
  id bigint generated always as identity primary key,
  source_id uuid not null references source (id),
  source_record_id text not null,
  content_hash text not null,               -- sha256 of the canonical payload
  blob_uri text not null,                   -- storage object holding the page
  blob_line integer,                        -- 0-based line in that object
  first_seen_run uuid references source_run (id),
  last_seen_run uuid references source_run (id),
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, source_record_id, content_hash)
);
alter table raw_record enable row level security;

-- Places ---------------------------------------------------------------------

create table establishment (
  id uuid primary key default gen_random_uuid(),
  public_id text unique not null,           -- stable public slug, never changes
  jurisdiction_id uuid not null references jurisdiction (id),
  name text not null,                       -- as published by the source
  name_normalized text not null,            -- for matching and search
  display_name text,                        -- cleaned casing for the app
  address_line1 text,
  address_line2 text,
  locality text,
  region text,
  postal_code text,
  country_code char(2) not null,
  phone text,
  establishment_type text,
  native_type text,
  risk_level text not null default 'unknown'
    check (risk_level in ('high', 'medium', 'low', 'unknown')),
  native_risk_category text,
  geom geography(Point, 4326),
  geocode_source text,                      -- source | census | nominatim | manual
  geocode_quality text,
  status text not null default 'active'
    check (status in ('active', 'closed_permanently', 'unknown')),
  first_seen_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table establishment enable row level security;
create index establishment_geom_idx on establishment using gist (geom);
create index establishment_name_trgm_idx on establishment
  using gin (name_normalized gin_trgm_ops);
create index establishment_jurisdiction_idx on establishment (jurisdiction_id);

-- When two places are merged, the retired public_id keeps resolving.
create table establishment_alias (
  public_id text primary key,
  establishment_id uuid not null references establishment (id),
  reason text not null,                     -- 'merge' | 'split' | 'manual'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table establishment_alias enable row level security;

create table establishment_source_link (
  establishment_id uuid not null references establishment (id),
  source_id uuid not null references source (id),
  source_business_id text not null,
  match_method text not null,               -- source_id | name_address_geo | manual
  match_confidence numeric(3, 2) not null default 1.0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (source_id, source_business_id)
);
alter table establishment_source_link enable row level security;
create index establishment_source_link_establishment_idx
  on establishment_source_link (establishment_id);

create table geocode_cache (
  address_hash text primary key,            -- sha256 of the normalized address
  normalized_address text not null,
  geom geography(Point, 4326),
  provider text not null,                   -- census | nominatim | manual
  match_quality text,
  geocoded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table geocode_cache enable row level security;

-- Inspections and violations -------------------------------------------------

create table inspection (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references establishment (id),
  source_id uuid not null references source (id),
  source_inspection_id text not null,
  inspection_date date not null,            -- local date in the jurisdiction
  inspection_type text not null check (inspection_type in
    ('routine', 'follow_up', 'complaint', 'pre_opening', 'consultation', 'other')),
  native_inspection_type text,
  score numeric,
  score_direction text check (score_direction in ('lower_better', 'higher_better')),
  red_points numeric,
  blue_points numeric,
  native_result text,                       -- exactly as published
  result_normalized text check (result_normalized in
    ('pass', 'conditional', 'fail', 'closed', 'not_applicable', 'unknown')),
  closed_business boolean,
  report_url text,
  raw_record_ids bigint[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, source_inspection_id)
);
alter table inspection enable row level security;
create index inspection_establishment_date_idx
  on inspection (establishment_id, inspection_date desc);
create index inspection_date_idx on inspection (inspection_date desc);

create table violation_code (
  id uuid primary key default gen_random_uuid(),
  code_set text not null,                   -- which code list, 'us-wa-2024'
  code text not null,                       -- WA item, '0600'
  rating_system_id uuid references rating_system (id),
  severity text not null check (severity in ('critical', 'non_critical', 'unknown')),
  default_points numeric,
  category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (code_set, code)
);
alter table violation_code enable row level security;

-- Plain-language text. Model drafts stay 'llm_draft' until a maintainer
-- approves them, and the app only shows 'approved' text.
create table violation_code_text (
  violation_code_id uuid not null references violation_code (id),
  locale text not null,                     -- BCP 47
  official_text text,
  plain_title text,
  plain_explanation text,
  review_status text not null default 'draft'
    check (review_status in ('draft', 'llm_draft', 'approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (violation_code_id, locale)
);
alter table violation_code_text enable row level security;

create table violation (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references inspection (id) on delete cascade,
  source_violation_id text not null,        -- source key or a synthesized stable hash
  violation_code_id uuid references violation_code (id),
  native_code text,
  severity text not null check (severity in ('critical', 'non_critical', 'unknown')),
  points numeric,
  original_text text not null,              -- exactly as published
  original_locale text not null default 'en-US',
  raw_record_id bigint references raw_record (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (inspection_id, source_violation_id)
);
alter table violation enable row level security;
create index violation_code_idx on violation (violation_code_id);

-- Ratings --------------------------------------------------------------------

-- Every Klybite rating method, with its parameters. The formula lives in
-- code and docs. This row records which parameters a version used.
create table rating_method (
  version text primary key,                 -- 'kly-wa-v1'
  description text not null,
  params jsonb not null,
  effective_from date not null,
  applies_to_rating_systems text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table rating_method enable row level security;

-- F12: recomputed daily, but a new as_of row is written only when tier,
-- metric, percentile or confidence changes. Past rows are never edited
-- except to clear is_current.
create table klybite_rating (
  establishment_id uuid not null references establishment (id),
  method_version text not null references rating_method (version),
  as_of date not null,
  tier text not null check (tier in ('A', 'B', 'C', 'D', 'NEW', 'UNRATED')),
  metric numeric,
  percentile numeric(5, 2) check (percentile between 0 and 100),
  inspections_used uuid[] not null,
  confidence text not null check (confidence in ('high', 'medium', 'low')),
  override_reason text,                     -- 'recent_closure' | 'repeat_followups'
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (establishment_id, method_version, as_of)
);
alter table klybite_rating enable row level security;
create unique index klybite_rating_one_current_idx
  on klybite_rating (establishment_id, method_version) where is_current;

-- The jurisdiction's own rating. 'published' is copied as is from the source.
-- 'reproduced' is Klybite recomputing it from inspections, to check our work.
create table native_rating (
  establishment_id uuid not null references establishment (id),
  rating_system_id uuid not null references rating_system (id),
  origin text not null check (origin in ('published', 'reproduced')),
  as_of date not null,
  value text not null,
  value_rank integer,                       -- 1 = best
  inspections_used uuid[],                  -- set for reproduced ratings
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (establishment_id, rating_system_id, origin, as_of)
);
alter table native_rating enable row level security;

-- Corrections ----------------------------------------------------------------

create table correction_request (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid references establishment (id),
  category text not null check (category in ('wrong_location', 'wrong_details',
    'closed', 'data_error', 'business_dispute', 'other')),
  message text not null,
  contact_email text,
  status text not null default 'open' check (status in
    ('open', 'resolved_processing_error', 'referred_to_agency', 'rejected')),
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table correction_request enable row level security;

-- Keep updated_at honest on every table above.
do $$
declare
  t text;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public'
      and c.column_name = 'updated_at'
      and tb.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger %I before update on public.%I '
      'for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;
