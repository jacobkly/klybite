-- Red points Klybite works out, for a county that publishes violations but no points.
--
-- Most items on the state form have one fixed amount. A few are worth two, depending on
-- something the county may not say. So there's a lowest and a highest total, and a place only
-- gets a letter when both lead to the same one. The rest are UNRATED (unclear_points).
--
-- This stays kly-wa-v3. No inspection had these before, so no existing rating changes.
--
-- Safe to run more than once.

alter table inspection
  add column if not exists red_points_low numeric,
  add column if not exists red_points_high numeric;

alter table inspection drop constraint if exists inspection_worked_out_points;
alter table inspection add constraint inspection_worked_out_points check (
  (red_points_low is null and red_points_high is null)
  or (red_points_low <= red_points_high and red_points_low is not null and score is null)
);

comment on column inspection.red_points_low is
  'Lowest red points the violations can add up to, worked out by Klybite from the state form. '
  'Only for a county that publishes no points. score and red_points are the county''s own, so '
  'they stay empty then.';
comment on column inspection.red_points_high is
  'Highest red points the violations can add up to. The same as red_points_low when the form '
  'leaves no doubt.';

update rating_method set
  description = description || ' Where a county publishes no points, they are worked out from '
    'the state form, and there is only a letter when the lowest and the highest possible '
    'points give the same one.',
  params = params || '{"unclear_points": "no letter when the lowest and the highest points the state form allows give different letters"}'::jsonb
where version = 'kly-wa-v3' and not params ? 'unclear_points';

comment on column klybite_rating.override_reason is
  'recent_closure, repeat_followups, missing_points or unclear_points';
