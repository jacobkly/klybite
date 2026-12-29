-- Pierce County, WA: the jurisdiction, its food safety ratings and its permit site, checked
-- live on 2026-12-28. See backend/klybite/ingest/accela/SCHEMA.md.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-pierce',
  'Pierce County, Washington',
  'US',
  'US-WA',
  'Pierce County',
  'America/Los_Angeles',
  'en-US',
  'https://www.tpchd.org'
)
on conflict (slug) do nothing;

-- Values match the site's Grade field exactly. None has a rank: the map names a rank with King
-- County's words, so a "Great" ranked 1 would read as "Excellent".
insert into rating_system (code, kind, labels, description, source_url)
values (
  'us-wa-pierce-rating',
  'tier_label',
  '[
    {"value": "Great", "label": "Great", "rank": null},
    {"value": "Okay", "label": "Okay", "rank": null},
    {"value": "Needs to Improve", "label": "Needs to Improve", "rank": null},
    {"value": "We are still new", "label": "We are still new", "rank": null}
  ]'::jsonb,
  'Tacoma-Pierce County Health Department food safety rating, as shown on its inspection '
  'site. The site shows no rating for some places.',
  'http://tpchd.org/rating'
)
on conflict (code) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, active)
select
  j.id,
  'us-wa-pierce-accela',
  'accela',
  'scrape_html',
  'https://aca-prod.accela.com/TPCHD',
  null,  -- the site states no license or terms
  'Tacoma-Pierce County Health Department, food facility inspections '
  '(aca-prod.accela.com/TPCHD).',
  'https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx'
  '?isFoodFacility=Y&TabName=APO',
  'Checked 2026-12-28. No robots.txt on the site and no terms shown. Klybite waits 10 '
  'seconds between requests and pulls once a week.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  rs.id,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": true,
    "closures": true, "incremental": false, "history": "10 newest inspections"}'::jsonb,
  interval '21 days',
  false
from jurisdiction j, rating_system rs
where j.slug = 'us-wa-pierce' and rs.code = 'us-wa-pierce-rating'
on conflict (slug) do nothing;
