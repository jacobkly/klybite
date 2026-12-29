-- Kitsap County, WA: the jurisdiction, its food safety ratings and its inspection pages,
-- checked live on 2026-12-29. See backend/klybite/ingest/kitsap/SCHEMA.md.
--
-- `active` is false, so the county isn't listed anywhere public yet.
--
-- Safe to run more than once.

insert into jurisdiction (slug, name, country_code, subdivision_code, admin_area,
  timezone, default_locale, website_url)
values (
  'us-wa-kitsap',
  'Kitsap County, Washington',
  'US',
  'US-WA',
  'Kitsap County',
  'America/Los_Angeles',
  'en-US',
  'https://www.kitsappublichealth.org'
)
on conflict (slug) do nothing;

-- Values match the map layer's SafetyCategory field exactly. None has a rank: the map names a
-- rank with King County's words, so a "Best" ranked 1 would read as "Excellent".
insert into rating_system (code, kind, labels, description, source_url)
values (
  'us-wa-kitsap-rating',
  'tier_label',
  '[
    {"value": "BEST", "label": "Best", "rank": null},
    {"value": "GREAT", "label": "Great", "rank": null},
    {"value": "OKAY", "label": "Okay", "rank": null},
    {"value": "NEEDS IMPROVEMENT", "label": "Needs Improvement", "rank": null},
    {"value": "NEW", "label": "New", "rank": null}
  ]'::jsonb,
  'Kitsap Public Health District food safety rating, based on the average score of the last '
  'two years.',
  'https://www.kitsappublichealth.org/foodsigns'
)
on conflict (code) do nothing;

insert into source (jurisdiction_id, slug, adapter, access_method, base_url, license,
  attribution_text, attribution_url, robots_note, commercial_ok, native_rating_system_id,
  capabilities, expected_update_interval, active)
select
  j.id,
  'us-wa-kitsap-foodscores',
  'kitsap',
  'scrape_html',
  'https://secure.kitsappublichealth.org/FoodProgram',
  null,  -- no license or terms found
  'Kitsap Public Health District, food establishment scores (kitsappublichealth.org).',
  'https://www.kitsappublichealth.org/foodsigns',
  'Checked 2026-12-29. No robots.txt on secure.kitsappublichealth.org and no terms found. '
  'The place list is a public map layer. Klybite waits 2 seconds between requests and pulls '
  'once a week.',
  -- Unknown, so there's no bulk export of this county until it says reuse is fine.
  false,
  rs.id,
  '{"coordinates": false, "points": true, "violations": true, "published_rating": true,
    "closures": true, "incremental": false, "history": "about 3 years"}'::jsonb,
  interval '21 days',
  false
from jurisdiction j, rating_system rs
where j.slug = 'us-wa-kitsap' and rs.code = 'us-wa-kitsap-rating'
on conflict (slug) do nothing;
