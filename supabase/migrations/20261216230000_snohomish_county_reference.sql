-- Snohomish County, WA: the jurisdiction and its inspection site, checked live on
-- 2026-12-16. See backend/klybite/ingest/envision/SCHEMA.md.
--
-- The county publishes a score for each inspection and no grade for the place, so
-- there's no rating system row. It uses the same state inspection form as King County,
-- so kly-wa-v1 applies as it is.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-snohomish',
  'Snohomish County, Washington',
  'US',
  'US-WA',
  'Snohomish County',
  'America/Los_Angeles',
  'en-US',
  'https://www.snohd.org'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval)
select
  j.id,
  'us-wa-snohomish-envision',
  'envision',
  'api',
  'https://snohomishonline.envisionconnect.com',
  null,  -- the site states no license or terms
  'Snohomish County Health Department, food inspection results '
  '(snohomishonline.envisionconnect.com).',
  'https://snohomishonline.envisionconnect.com/#/pa1/search',
  'Checked 2026-12-16. No robots.txt on the site and no terms shown. Klybite waits 2 '
  'seconds between requests and pulls once a week.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  '{"coordinates": false, "points": false, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "about 3 years"}'::jsonb,
  -- Pulled weekly, and the county inspects places every working day.
  interval '21 days'
from jurisdiction j
where j.slug = 'us-wa-snohomish'
on conflict (slug) do nothing;
