-- Thurston County goes public with what it posts, about the last month of inspections.
-- `short_history` lets the API and the site say so, since most places have one inspection
-- (too few for a letter) and places not inspected lately are missing.
-- See backend/klybite/ingest/thurston/SCHEMA.md.
--
-- Safe to run more than once. The next geocode run puts the good pins back.

update source
set active = true, capabilities = capabilities || '{"short_history": true}'::jsonb
where slug = 'us-wa-thurston-lookup'
  and not (active and capabilities @> '{"short_history": true}'::jsonb);

-- About half of these addresses come without a city or ZIP, and the geocoder put a few of
-- them in another county. It now checks the county border first, so drop the old answers.
update establishment e
set geom = null, geocode_source = null, geocode_quality = null
from jurisdiction j
where j.id = e.jurisdiction_id and j.slug = 'us-wa-thurston'
  and e.geocode_source = 'census'
  and coalesce(trim(e.locality), '') = '' and coalesce(trim(e.postal_code), '') = '';
