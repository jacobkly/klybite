-- Yakima County, WA: the jurisdiction and its public Power BI report, checked live on
-- 2026-12-31. See backend/klybite/ingest/yakima/SCHEMA.md.
--
-- The report only holds inspections since September 2025. So a place that isn't in it may be
-- open and fine, and `full_list` keeps the pipeline from marking it as gone.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-yakima',
  'Yakima County, Washington',
  'US',
  'US-WA',
  'Yakima County',
  'America/Los_Angeles',
  'en-US',
  'https://www.yakimacounty.us'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, full_list, active)
select
  j.id,
  'us-wa-yakima-powerbi',
  'yakima',
  'api',
  'https://www.yakimacounty.us/333/Food-Inspections',
  null,  -- none stated, and the county's site says all rights reserved
  'Yakima Health District, food inspections (yakimacounty.us).',
  'https://www.yakimacounty.us/333/Food-Inspections',
  'Checked 2026-12-31. robots.txt on yakimacounty.us allows the page and the report''s host '
  'has none. The terms are unclear and a maintainer decided to use it, see data-sources.md. '
  'Klybite makes about 4 requests once a week, 2 seconds apart.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "since September 2025",
    "short_history": true}'::jsonb,
  interval '45 days',
  false,
  false
from jurisdiction j
where j.slug = 'us-wa-yakima'
on conflict (slug) do nothing;
