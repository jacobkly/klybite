-- Kitsap County goes public. Its first full download is done, and 22 places checked against
-- the county's own site on 2026-12-30 all matched. See backend/klybite/ingest/kitsap/SCHEMA.md.
--
-- Safe to run more than once.

update source set active = true where slug = 'us-wa-kitsap-foodscores' and not active;
