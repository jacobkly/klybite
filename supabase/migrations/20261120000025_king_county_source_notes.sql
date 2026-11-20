-- What T5 discovery found about King County r878-4sxa, checked live on 2026-11-19.
-- See backend/klybite/ingest/king/SCHEMA.md.
--
-- Safe to run more than once.

-- Where a source asks people to send readers for the official record.
alter table source add column if not exists attribution_url text;

update source set
  terms_url = 'https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa/about_data',
  attribution_url = 'https://kingcounty.gov/en/dept/dph/health-safety/food-safety/search-restaurant-safety-ratings',
  robots_note = 'Checked 2026-11-19. Crawl-delay: 1. /resource/ is allowed. '
    '/OData.svc/ and /api/odata/ are disallowed and not used.',
  -- Every row shares one :updated_at, so each sync pulls the whole dataset
  -- and diffs by content hash. There is no incremental watermark.
  capabilities = capabilities || '{"incremental": false}'::jsonb
where slug = 'us-wa-king-socrata-r878';

-- The Grade column also publishes "Not Rated" and "Rating Not Available".
-- They are stored exactly as published, with no rank.
update rating_system set labels = '[
    {"value": "Excellent", "label": "Excellent", "rank": 1,
     "description": "Few or no red critical violations over recent routine inspections."},
    {"value": "Good", "label": "Good", "rank": 2,
     "description": "Some red critical violations over recent routine inspections."},
    {"value": "Okay", "label": "Okay", "rank": 3,
     "description": "Many red critical violations over recent routine inspections."},
    {"value": "Needs To Improve", "label": "Needs To Improve", "rank": 4,
     "description": "Closed by Public Health in the last 90 days, or needed multiple return inspections to fix unsafe practices."},
    {"value": "Not Rated", "label": "Not Rated", "rank": null,
     "description": "King County has not given this place a rating."},
    {"value": "Rating Not Available", "label": "Rating Not Available", "rank": null,
     "description": "King County does not have a rating to show for this place right now."}
  ]'::jsonb
where code = 'us-wa-king-placard';
