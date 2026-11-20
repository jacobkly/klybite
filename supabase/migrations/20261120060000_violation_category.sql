-- Violation categories: Klybite's own groups for the official inspection report items,
-- so a page can show "Food temperatures (3)" and a short blurb before every code has
-- plain-language text. Loaded from backend/klybite/content/violations/categories.toml.
-- Labels and blurbs follow the same review flow as violation_code_text: model drafts
-- stay 'llm_draft' until a maintainer approves them.
create table violation_category (
  key text primary key,                     -- 'temperature'
  sort_order int not null,
  label text not null,                      -- 'Food temperatures'
  blurb text,
  review_status text not null default 'draft'
    check (review_status in ('draft', 'llm_draft', 'approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table violation_category enable row level security;
create trigger violation_category_set_updated_at before update on violation_category
  for each row execute function set_updated_at();

alter table violation_code
  add constraint violation_code_category_fkey
  foreign key (category) references violation_category (key);

