-- kly-id-v1: give Idaho the same standard as Washington, before its first rating.
--
-- One red violation in Washington is typically 10 points. So one risk factor violation in
-- Idaho weighs as much as 10 red points, and the cuts are Washington's 5, 15 and 35 divided
-- by 10. Good retail practices no longer count, like blue points in Washington. See
-- backend/klybite/ratings/kly_id.py and the methodology doc.
--
-- No place has been rated with this method yet, so it keeps its version.
--
-- Safe to run more than once.

update rating_method set
  description =
    'For Idaho. Average risk factor score over the 3 most recent routine inspections in the '
    'last 36 months. One day counts once, by its worst inspection. One risk factor violation '
    'weighs as much as 10 red points in kly-wa-v3, so the cuts are the same standard: A up to '
    '0.5, B up to 1.5, C up to 3.5, D above. Fewer than 2 routine inspections gives NEW. No '
    'letter while a failed inspection that would count has no scores. A closure in the last 90 '
    'days gives D. Two or more follow-ups within 90 days of a counted inspection that came out '
    'above 3 caps the tier at C.',
  params = params || '{
    "inspection_metric": "risk factor score",
    "red_points_per_violation": 10,
    "tier_max_metric": {"A": 0.5, "B": 1.5, "C": 3.5}
  }'::jsonb
where version = 'kly-id-v1';
