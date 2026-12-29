-- kly-wa-v2: one day counts once. When a place has two or more routine inspections on
-- the same day, the one with the most red points counts and the others don't. In v1 all
-- of them counted, and which came first depended on a random id. Everything else is the
-- same as v1, so the parameters are copied from it.
--
-- Run the ingest once after this and before starting the new API. Places have no
-- kly-wa-v2 rating until then.
--
-- Safe to run more than once.

insert into rating_method (version, description, params, effective_from,
  applies_to_rating_systems)
select
  'kly-wa-v2',
  'Average red critical points over the most recent routine inspections in the last '
  '24 months. One day counts once, by its worst inspection. A up to 5, B up to 15, C up '
  'to 35, D above. Fewer than 2 routine inspections gives NEW. A closure in the last 90 '
  'days gives D. Two or more follow-ups within 90 days of a counted inspection caps the '
  'tier at C.',
  params || '{"same_day": "the inspection with the most red points counts"}'::jsonb,
  date '2026-12-29',
  applies_to_rating_systems
from rating_method where version = 'kly-wa-v1'
on conflict (version) do nothing;
