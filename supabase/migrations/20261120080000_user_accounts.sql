-- User accounts: username, email and password, with cookie sessions.
-- Self-hosted (no third-party auth). Passwords are argon2id hashes. Session and email
-- tokens are random and only their SHA-256 hash is stored, so a database leak can't be
-- replayed as a login. OAuth sign-in can be added later as another table.
create table app_user (
  id uuid primary key default gen_random_uuid(),
  username text not null check (username ~ '^[A-Za-z0-9_]{3,30}$'),
  email text not null check (email = lower(email) and length(email) <= 254),
  password_hash text not null,
  email_verified_at timestamptz,
  failed_logins int not null default 0,      -- in a row, reset on success
  locked_until timestamptz,                  -- set after too many failed logins
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index app_user_username_key on app_user (lower(username));
create unique index app_user_email_key on app_user (email);
alter table app_user enable row level security;
create trigger app_user_set_updated_at before update on app_user
  for each row execute function set_updated_at();

-- One row per signed-in browser. The cookie holds the token, this holds its hash.
create table user_session (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user (id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index user_session_user_idx on user_session (user_id);
alter table user_session enable row level security;
create trigger user_session_set_updated_at before update on user_session
  for each row execute function set_updated_at();

-- One-time links sent by email: confirm an address, or reset a password.
create table user_email_token (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user (id) on delete cascade,
  purpose text not null check (purpose in ('verify_email', 'reset_password')),
  email text not null,                       -- the address it was sent to
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index user_email_token_user_idx on user_email_token (user_id, purpose, created_at);
alter table user_email_token enable row level security;
create trigger user_email_token_set_updated_at before update on user_email_token
  for each row execute function set_updated_at();
