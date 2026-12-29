-- A source can be paused without hiding it. The places it already gave us stay on the site with
-- their attribution, and the daily job stops asking it for more.
alter table source add column paused_reason text;

comment on column source.paused_reason is
  'Why nothing is pulled from this source right now. Null means it is pulled as usual.';
