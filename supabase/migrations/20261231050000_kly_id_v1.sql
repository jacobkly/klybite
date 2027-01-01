-- kly-id-v1: the Klybite tier for Idaho.
--
-- Idaho publishes two scores for an inspection and no points: the risk factor violations and
-- the good retail practice violations, each with repeats counted once more. State rules
-- (IDAPA 16.02.19.841) say how high each may be before someone has to come back. The cuts
-- below come from those. See backend/klybite/ratings/kly_id.py and the methodology doc.
--
-- Where a department publishes reports without the two scores, Klybite counts them. The first
-- goes in red_points_low and red_points_high, and the second in a new column here.
--
-- Safe to run more than once.

alter table inspection add column if not exists blue_points_worked_out numeric;

alter table inspection drop constraint if exists inspection_worked_out_second_score;
alter table inspection add constraint inspection_worked_out_second_score check (
  blue_points_worked_out is null or (red_points_low is not null and blue_points is null)
);

comment on column inspection.blue_points_worked_out is
  'Good retail practice violations counted by Klybite from the report, with repeats counted '
  'once more. Only for a source in Idaho that publishes no scores. blue_points is the '
  'department''s own, so it stays empty then.';

insert into rating_method (version, description, params, effective_from,
  applies_to_rating_systems)
values (
  'kly-id-v1',
  'For Idaho. Each inspection counts as its risk factor score or half its good retail '
  'practice score, whichever is higher. The metric is the average over the 3 most recent '
  'routine inspections in the last 36 months. One day counts once, by its worst inspection. '
  'A up to 1, B up to 3, C up to 5, D above. Fewer than 2 routine inspections gives NEW. No '
  'letter while a failed inspection that would count has no scores. A closure in the last 90 '
  'days gives D. Two or more follow-ups within 90 days of a counted inspection that came out '
  'above 3 caps the tier at C.',
  '{
    "window_months": 36,
    "min_routine_inspections": 2,
    "inspections_by_risk": {"high": 3, "medium": 3, "low": 3, "unknown": 3},
    "inspection_metric": "the higher of the risk factor score and half the good retail practice score",
    "tier_max_metric": {"A": 1, "B": 3, "C": 5},
    "closure_days": 90,
    "closure_tier": "D",
    "followup_window_days": 90,
    "followup_min_count": 2,
    "followup_cap_tier": "C",
    "followup_over": 3,
    "same_day": "the inspection with the highest metric counts, the others that day do not",
    "missing_points": "no letter when a failed inspection that would count has no scores",
    "percentile": "share of rated places in the jurisdiction whose metric is greater than or equal to this place"
  }'::jsonb,
  date '2026-12-31',
  '{}'::text[]
)
on conflict (version) do nothing;
