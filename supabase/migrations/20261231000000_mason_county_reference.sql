-- Mason County, WA: the jurisdiction and its public inspection portal, checked live on
-- 2026-12-31. See backend/klybite/ingest/mason/SCHEMA.md.
--
-- `active` is false, so the county isn't listed anywhere public yet. The county gives places
-- no rating of its own, so there's no rating system.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-mason',
  'Mason County, Washington',
  'US',
  'US-WA',
  'Mason County',
  'America/Los_Angeles',
  'en-US',
  'https://masoncountywa.gov'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, active)
select
  j.id,
  'us-wa-mason-inspect2go',
  'mason',
  'scrape_html',
  'https://mason.inspect2go33.com/Public',
  null,  -- no license or terms found
  'Mason County Public Health and Human Services, food inspections (masoncountywa.gov).',
  'https://masoncountywa.gov/departments/public_health/environmental_health/food_safety/food_safety_inspections.php',
  'Checked 2026-12-31. No robots.txt on the portal or on masoncountywa.gov and no terms found. '
  'Klybite waits 2 seconds between requests and pulls once a week.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "since August 2024"}'::jsonb,
  interval '21 days',
  false
from jurisdiction j
where j.slug = 'us-wa-mason'
on conflict (slug) do nothing;
