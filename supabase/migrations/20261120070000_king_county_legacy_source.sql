-- King County's legacy inspection dataset (vbyt-shxd), 2006 to November 2025.
-- It stopped updating when the county moved to its new Permit Center in December
-- 2025. Klybite uses it for history before 2021 only. From 2021 on, the current
-- dataset (r878-4sxa) wins. Legacy businesses are linked to current places through
-- shared inspection serials, so this source never creates a place of its own.
insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, terms_url, commercial_ok, native_rating_system_id, capabilities,
  expected_update_interval)
select
  j.id,
  'us-wa-king-socrata-vbyt',
  'king_socrata_legacy',
  'api',
  'https://data.kingcounty.gov/resource/vbyt-shxd.json',
  'Public Domain',
  'Public Health - Seattle & King County, Food Establishment Inspections, 2006 to 2025 '
  '(data.kingcounty.gov). Public domain.',
  'https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspections-spatial-/vbyt-shxd',
  true,
  null,
  '{"coordinates": true, "points": true, "violations": true, "published_rating": false,
    "history_from": "2006-01-02", "history_to": "2020-12-31", "frozen": true}'::jsonb,
  -- Frozen, so it's never late. The daily run still checks it for corrections.
  interval '100 years'
from jurisdiction j
where j.slug = 'us-wa-king'
on conflict (slug) do nothing;
