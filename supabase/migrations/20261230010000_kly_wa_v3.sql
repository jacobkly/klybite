-- kly-wa-v3: no letter while a failed inspection's points are missing. When a place failed
-- a routine inspection that would count and we don't have its red points, the average
-- would leave out the worst visit. The tier is UNRATED (missing_points) until then.
-- Everything else is the same as v2, so the parameters are copied from it.
--
-- The API reads only kly-wa-v3 ratings from its next start. Places with no such inspection
-- get the same rating from both methods, so theirs is carried over and the site never goes
-- without letters. The next ingest rates the rest.
--
-- Safe to run more than once.

insert into rating_method (version, description, params, effective_from,
  applies_to_rating_systems)
select
  'kly-wa-v3',
  'Average red critical points over the most recent routine inspections in the last '
  '24 months. One day counts once, by its worst inspection. A up to 5, B up to 15, C up '
  'to 35, D above. Fewer than 2 routine inspections gives NEW. No letter while a failed '
  'inspection that would count has no red points. A closure in the last 90 days gives D. '
  'Two or more follow-ups within 90 days of a counted inspection caps the tier at C.',
  params || '{"missing_points": "no letter when a failed inspection that would count has no red points"}'::jsonb,
  date '2026-12-30',
  applies_to_rating_systems
from rating_method where version = 'kly-wa-v2'
on conflict (version) do nothing;

insert into klybite_rating (establishment_id, method_version, as_of, tier, metric, percentile,
  inspections_used, confidence, override_reason, is_current)
select k.establishment_id, 'kly-wa-v3', k.as_of, k.tier, k.metric, k.percentile,
  k.inspections_used, k.confidence, k.override_reason, true
from klybite_rating k
where k.method_version = 'kly-wa-v2' and k.is_current
  and not exists (
    select 1 from inspection i
    where i.establishment_id = k.establishment_id and i.inspection_type = 'routine'
      and (i.score is null or i.red_points is null)
      and (i.closed_business or i.result_normalized in ('fail', 'closed'))
      -- 24 months for the rating, and 12 more for the trend
      and i.inspection_date >= k.as_of - interval '36 months'
  )
on conflict do nothing;

insert into klybite_trend (establishment_id, method_version, compared_to, past_tier,
  past_metric, direction)
select t.establishment_id, 'kly-wa-v3', t.compared_to, t.past_tier, t.past_metric, t.direction
from klybite_trend t
where t.method_version = 'kly-wa-v2'
  and exists (
    select 1 from klybite_rating k
    where k.establishment_id = t.establishment_id and k.method_version = 'kly-wa-v3'
  )
on conflict do nothing;

comment on column klybite_rating.override_reason is
  'recent_closure, repeat_followups or missing_points';
