-- Chains: locations of the same brand within one jurisdiction, so people can compare
-- locations and see a chain-wide average. Built by the rating step from the place
-- names (klybite/chains.py). Derived data only. Rebuilt from scratch on every run.
create table chain (
  id uuid primary key default gen_random_uuid(),
  jurisdiction_id uuid not null references jurisdiction (id),
  slug text not null,                       -- public id, unique within the jurisdiction
  name text not null,
  match text not null check (match in ('curated', 'name')),  -- how locations were grouped
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (jurisdiction_id, slug)
);
alter table chain enable row level security;
create trigger chain_set_updated_at before update on chain
  for each row execute function set_updated_at();

-- One chain per place at most. matched_key is the name key that put it there.
create table chain_member (
  establishment_id uuid primary key references establishment (id),
  chain_id uuid not null references chain (id) on delete cascade,
  matched_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table chain_member enable row level security;
create trigger chain_member_set_updated_at before update on chain_member
  for each row execute function set_updated_at();
create index chain_member_chain_idx on chain_member (chain_id);
