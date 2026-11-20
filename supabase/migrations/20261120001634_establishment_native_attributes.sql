-- Source-specific place details that don't deserve their own column, kept as
-- published. King County: seating_range, parcel_number, program_identifier.
-- parcel_number feeds the parcel geocoder (T15).
alter table establishment
  add column if not exists native_attributes jsonb not null default '{}';

-- Inspections are looked up by source when a run replaces a source's data.
create index if not exists inspection_source_idx on inspection (source_id);
