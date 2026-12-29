-- A store is every permit in a jurisdiction with the same name at the same address. Lists show
-- a store once, so they look up a permit's siblings all the time.
create index establishment_store_idx on establishment
  (jurisdiction_id, name_normalized, address_line1);
