-- Idaho: three health districts and their food inspections, checked live on 2026-12-31. See
-- backend/klybite/ingest/paragon/SCHEMA.md and backend/klybite/ingest/accela_permits/SCHEMA.md.
--
-- In Idaho the health district inspects, not the county, and its site doesn't say which county
-- a place is in. So each district is one jurisdiction. Together they cover 20 counties, and
-- every one of them has its own border.
--
-- `active` is false, so none of them is listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values
  ('us-id-southeastern', 'Southeastern Idaho Public Health, Idaho', 'US', 'US-ID',
   'Southeastern Idaho', 'America/Boise', 'en-US', 'https://www.siphidaho.org'),
  ('us-id-eastern', 'Eastern Idaho Public Health, Idaho', 'US', 'US-ID',
   'Eastern Idaho', 'America/Boise', 'en-US', 'https://eiph.id.gov'),
  ('us-id-central', 'Central District Health, Idaho', 'US', 'US-ID',
   'Central Idaho', 'America/Boise', 'en-US', 'https://cdh.idaho.gov')
on conflict (slug) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, full_list, active)
select j.id, s.slug, s.adapter, 'scrape_html', s.base_url, null, s.attribution, s.base_url,
  s.robots, false, null, s.capabilities::jsonb, s.every, true, false
from (values
  (
    'us-id-southeastern',
    'us-id-southeastern-paragon',
    'paragon',
    'https://www.inspectionsonline.us/id/bannockpocatello/inspect.nsf',
    'Southeastern Idaho Public Health, food inspections (siphidaho.org).',
    'Checked 2026-12-31. The site has no robots.txt and no terms of use on its search pages. '
    'Klybite asks for one page every 3 seconds, once a week.',
    '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
      "closures": false, "incremental": false, "history": "about 30 inspections a place"}',
    interval '7 days'
  ),
  (
    'us-id-eastern',
    'us-id-eastern-paragon',
    'paragon',
    'https://www.inspectionsonline.us/id/bonnevilleidahofalls/inspect.nsf',
    'Eastern Idaho Public Health, food inspections (eiph.id.gov).',
    'Checked 2026-12-31. The site has no robots.txt and no terms of use on its search pages. '
    'Klybite asks for one page every 3 seconds, once a week.',
    '{"coordinates": false, "points": true, "violations": true, "published_rating": false,
      "closures": false, "incremental": false, "history": "about 30 inspections a place"}',
    interval '7 days'
  ),
  (
    'us-id-central',
    'us-id-central-accela',
    'accela_permits',
    'https://aca-prod.accela.com/CDH',
    'Central District Health, food permits and inspections (cdh.idaho.gov).',
    'Checked 2026-12-31. No robots.txt on the site and no terms shown. The '
    'permit search is open to anyone without an account. Klybite asks for one page every 10 '
    'seconds, once a week, and never signs in.',
    -- Results go back years, but only reports from about August 2026 on can be read
    '{"coordinates": false, "points": false, "violations": true, "published_rating": false,
      "closures": false, "incremental": false,
      "history": "every result, violations since August 2026", "short_history": true}',
    interval '7 days'
  )
) as s (jurisdiction, slug, adapter, base_url, attribution, robots, capabilities, every)
join jurisdiction j on j.slug = s.jurisdiction
on conflict (slug) do nothing;
