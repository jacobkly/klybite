-- King County, WA reference data: the jurisdiction, its placard rating system,
-- the r878-4sxa source and the kly-wa-v1 Klybite method.
--
-- Safe to run more than once. Existing rows are left alone. Changing any of
-- this later goes in a new migration, and changing a rating rule means a new
-- method version, never an edit to kly-wa-v1.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-king',
  'King County, Washington',
  'US',
  'US-WA',
  'King County',
  'America/Los_Angeles',
  'en-US',
  'https://kingcounty.gov/en/dept/dph/health-safety/food-safety/inspection-rating-system'
)
on conflict (slug) do nothing;

-- Values match the source's Grade column exactly. Rank 1 is best.
insert into rating_system (code, kind, labels, description, source_url)
values (
  'us-wa-king-placard',
  'tier_label',
  '[
    {"value": "Excellent", "label": "Excellent", "rank": 1,
     "description": "Few or no red critical violations over recent routine inspections."},
    {"value": "Good", "label": "Good", "rank": 2,
     "description": "Some red critical violations over recent routine inspections."},
    {"value": "Okay", "label": "Okay", "rank": 3,
     "description": "Many red critical violations over recent routine inspections."},
    {"value": "Needs To Improve", "label": "Needs To Improve", "rank": 4,
     "description": "Closed by Public Health in the last 90 days, or needed multiple return inspections to fix unsafe practices."}
  ]'::jsonb,
  'King County food safety placard. Averages red critical points over the last 4 routine '
  'inspections (Risk III) or last 2 (Risk I and II). Risk III: Excellent up to 3.75, '
  'Good up to 16.25. Risk I and II: Excellent at 0, Good up to 5. Okay above that. '
  'Needs To Improve overrides the score after a closure in 90 days or repeated return inspections.',
  'https://kingcounty.gov/en/dept/dph/health-safety/food-safety/inspection-rating-system/rating-system'
)
on conflict (code) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, commercial_ok, native_rating_system_id, capabilities,
  expected_update_interval)
select
  j.id,
  'us-wa-king-socrata-r878',
  'king_socrata',
  'api',
  'https://data.kingcounty.gov/resource/r878-4sxa.json',
  'Public Domain',
  'Public Health - Seattle & King County, Food Establishment Inspection Data '
  '(data.kingcounty.gov). Public domain.',
  true,
  rs.id,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": true,
    "history_from": "2021-01-01"}'::jsonb,
  -- King publishes weekly to monthly. Freshness alerts fire after this long.
  interval '14 days'
from jurisdiction j, rating_system rs
where j.slug = 'us-wa-king' and rs.code = 'us-wa-king-placard'
on conflict (slug) do nothing;

-- Parameters for kly-wa-v1. The formula itself lives in code and in the
-- methodology doc. Tests check that the code and this row agree.
insert into rating_method (version, description, params, effective_from,
  applies_to_rating_systems)
values (
  'kly-wa-v1',
  'Average red critical points over the most recent routine inspections in the last '
  '24 months. A up to 5, B up to 15, C up to 35, D above. Fewer than 2 routine '
  'inspections gives NEW. A closure in the last 90 days gives D. Two or more follow-ups '
  'within 90 days of a counted inspection caps the tier at C.',
  '{
    "window_months": 24,
    "min_routine_inspections": 2,
    "inspections_by_risk": {"high": 4, "medium": 2, "low": 2, "unknown": 3},
    "tier_max_metric": {"A": 5, "B": 15, "C": 35},
    "closure_days": 90,
    "closure_tier": "D",
    "followup_window_days": 90,
    "followup_min_count": 2,
    "followup_cap_tier": "C",
    "percentile": "share of rated places in the jurisdiction whose metric is greater than or equal to this place"
  }'::jsonb,
  date '2026-11-19',
  array['us-wa-king-placard']
)
on conflict (version) do nothing;
