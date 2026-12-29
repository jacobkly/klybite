-- Two logins with only the rights they need, so neither the public API nor the ingest job signs
-- in as the owner of the database:
--
--   klybite_api     reads what the site shows, and nothing else. It can also use the account
--                   tables, which stay empty while accounts are off.
--   klybite_ingest  reads and writes inspection data. It can't see accounts.
--
-- They can't sign in until they get a password, which never belongs in a migration.
-- `klybite-ingest logins` sets it from the environment.
--
-- Every table has row level security on, so a login needs a grant and a policy. A new table
-- needs both too, and tests/test_logins.py fails until it has them.

do $$
declare
  shown text[] := array[
    'area_boundary', 'chain', 'chain_member', 'establishment', 'establishment_alias',
    'inspection', 'jurisdiction', 'klybite_rating', 'klybite_trend', 'native_rating',
    'rating_method', 'rating_system', 'source', 'source_run', 'violation',
    'violation_category', 'violation_code', 'violation_code_text'
  ];
  -- Only ingest reads these.
  behind text[] := array['establishment_source_link', 'geocode_cache', 'raw_record'];
  -- Only migrations write these, apart from a jurisdiction's outline.
  reference text[] := array['jurisdiction', 'rating_method', 'rating_system'];
  accounts text[] := array['app_user', 'user_email_token', 'user_session'];
  r text;
  t text;
begin
  -- Logins belong to the whole server, not one database, so they can outlive a rebuild.
  foreach r in array array['klybite_api', 'klybite_ingest'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
    execute format('grant connect on database %I to %I', current_database(), r);
    execute format('grant usage on schema public to %I', r);
  end loop;

  -- By default anyone who can sign in may connect and make temporary tables. Ingest needs
  -- those, the API doesn't.
  execute format('revoke connect, temporary on database %I from public', current_database());
  execute format('grant temporary on database %I to klybite_ingest', current_database());
  revoke create on schema public from public;

  foreach t in array shown loop
    execute format('grant select on %I to klybite_api', t);
    execute format('create policy api_read on %I for select to klybite_api using (true)', t);
  end loop;

  foreach t in array accounts loop
    execute format('grant select, insert, update, delete on %I to klybite_api', t);
    execute format(
      'create policy api_all on %I for all to klybite_api using (true) with check (true)', t);
  end loop;

  foreach t in array shown || behind loop
    if t = any(reference) then
      execute format('grant select on %I to klybite_ingest', t);
      execute format(
        'create policy ingest_read on %I for select to klybite_ingest using (true)', t);
    else
      execute format('grant select, insert, update, delete on %I to klybite_ingest', t);
      execute format(
        'create policy ingest_all on %I for all to klybite_ingest using (true) with check (true)',
        t);
    end if;
  end loop;

  grant update (boundary) on jurisdiction to klybite_ingest;
  create policy ingest_boundary on jurisdiction for update to klybite_ingest
    using (true) with check (true);
end
$$;

-- A request that hangs lets go of its connection instead of holding up the others. The API gives
-- up after 30 seconds too, this covers the case where it's gone.
alter role klybite_api set statement_timeout = '30s';
alter role klybite_api set lock_timeout = '5s';
alter role klybite_api set idle_in_transaction_session_timeout = '30s';
