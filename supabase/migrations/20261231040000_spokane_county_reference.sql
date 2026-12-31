-- Spokane County, WA: the jurisdiction and its yearly food inspection report, checked live on
-- 2026-12-31. See backend/klybite/ingest/spokane/SCHEMA.md.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-spokane',
  'Spokane County, Washington',
  'US',
  'US-WA',
  'Spokane County',
  'America/Los_Angeles',
  'en-US',
  'https://srhd.org'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, full_list, active)
select
  j.id,
  'us-wa-spokane-report',
  'spokane',
  'pdf',
  'https://assets.srhd.org/assets/media/documents/FoodReportWebsite.pdf',
  null,  -- none stated
  'Spokane Regional Health District, food inspection violations (srhd.org).',
  'https://assets.srhd.org/assets/media/documents/FoodReportWebsite.pdf',
  'Checked 2026-12-31. robots.txt allows the file and asks for 3 seconds between requests. '
  'The site has no rule about automated requests or reuse. Klybite asks for one file once a '
  'month.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  -- Klybite works the points out from the state form, so `points` is false.
  '{"coordinates": false, "points": false, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "December 2024 to January 2026",
    "short_history": true}'::jsonb,
  interval '400 days',  -- a new list about once a year
  false,  -- only places inspected in the list's year, so a missing one can still be open
  false
from jurisdiction j
where j.slug = 'us-wa-spokane'
on conflict (slug) do nothing;
