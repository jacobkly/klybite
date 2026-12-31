-- Whitman County, WA: the jurisdiction and its food inspection scores page, checked live on
-- 2026-12-31. See backend/klybite/ingest/whitman/SCHEMA.md.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-whitman',
  'Whitman County, Washington',
  'US',
  'US-WA',
  'Whitman County',
  'America/Los_Angeles',
  'en-US',
  'https://whitmancountypublichealth.org'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, active)
select
  j.id,
  'us-wa-whitman-page',
  'whitman',
  'scrape_html',
  'https://whitmancountypublichealth.org/environmental-health/food-safety/inspections-inspection-scores/whitman-county-food-inspection-scores',
  null,  -- none stated
  'Whitman County Public Health, food inspection scores (whitmancountypublichealth.org).',
  'https://whitmancountypublichealth.org/environmental-health/food-safety/inspections-inspection-scores/whitman-county-food-inspection-scores',
  'Checked 2026-12-31. robots.txt allows the page, and the site has no rule about automated '
  'requests or reuse. Klybite asks for one page once a week.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "2008 to present",
    "short_history": true}'::jsonb,
  interval '45 days',
  false
from jurisdiction j
where j.slug = 'us-wa-whitman'
on conflict (slug) do nothing;
