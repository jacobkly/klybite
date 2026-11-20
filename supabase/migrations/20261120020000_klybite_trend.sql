-- Where each place stood 12 months before its current rating. Written by the rating
-- step so feeds like "biggest improvements" don't recompute history on every request.
-- One row per place and method. Updated only when the comparison changes.
create table klybite_trend (
  establishment_id uuid not null references establishment (id),
  method_version text not null references rating_method (version),
  compared_to date not null,               -- the date the past tier was worked out for
  past_tier text not null check (past_tier in ('A', 'B', 'C', 'D', 'NEW', 'UNRATED')),
  past_metric numeric,
  direction text not null
    check (direction in ('improving', 'steady', 'declining', 'not_enough_data')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (establishment_id, method_version)
);
alter table klybite_trend enable row level security;
create trigger klybite_trend_set_updated_at before update on klybite_trend
  for each row execute function set_updated_at();
create index klybite_trend_direction_idx on klybite_trend (method_version, direction);

create index inspection_closed_idx on inspection (inspection_date desc) where closed_business;
