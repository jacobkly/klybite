-- Thurston County, WA: the jurisdiction and its food safety look-up page, checked live on
-- 2026-12-28. See backend/klybite/ingest/thurston/SCHEMA.md.
--
-- The page only holds the last month or so of inspections. So a place that isn't on it may be
-- open and fine, and `full_list` keeps the pipeline from marking it as gone.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

alter table source add column if not exists full_list boolean not null default true;
comment on column source.full_list is
  'Every pull holds all the places the source covers, so one that is missing from it is no '
  'longer listed. False for a source that only publishes recent inspections.';

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-thurston',
  'Thurston County, Washington',
  'US',
  'US-WA',
  'Thurston County',
  'America/Los_Angeles',
  'en-US',
  'https://www.thurstoncountywa.gov'
)
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  terms_url, attribution_text, attribution_url, robots_note, commercial_ok,
  native_rating_system_id, capabilities, expected_update_interval, full_list, active)
select
  j.id,
  'us-wa-thurston-lookup',
  'thurston',
  'scrape_html',
  'https://www.thurstoncountywa.gov/departments/public-health-and-social-services/'
  'environmental-health/food-safety/food-safety-look-up',
  null,  -- the site states no license
  'https://www.thurstoncountywa.gov/website-use-disclaimer',
  'Thurston County Public Health and Social Services, food safety look-up '
  '(thurstoncountywa.gov).',
  'https://www.thurstoncountywa.gov/departments/public-health-and-social-services/'
  'environmental-health/food-safety/food-safety-look-up',
  'Checked 2026-12-28. robots.txt allows this page and asks for no delay. Klybite asks for '
  'this one page once a week and nothing else on the site.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  null,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
    "closures": false, "incremental": false, "history": "about 30 days"}'::jsonb,
  interval '21 days',
  false,
  false
from jurisdiction j
where j.slug = 'us-wa-thurston'
on conflict (slug) do nothing;

-- Joining two places moves their correction requests along. Ingest only gets the link to the
-- place, not the messages or email addresses.
grant select (establishment_id), update (establishment_id) on correction_request
  to klybite_ingest;
drop policy if exists ingest_link on correction_request;
create policy ingest_link on correction_request for select to klybite_ingest using (true);
drop policy if exists ingest_relink on correction_request;
create policy ingest_relink on correction_request for update to klybite_ingest
  using (true) with check (true);
