-- Only for a freshly provisioned, disposable, loopback pilot database.
-- No finance data, no automatic enablement; never run as a production migration.
begin;
do $$ begin
  if current_database() !~ '^account_book_kbpilot_[0-9a-f]{16}$' or
     coalesce(host(inet_server_addr()), '') not in ('127.0.0.1', '::1')
    then raise exception 'KB_PILOT_DATABASE_REQUIRED'; end if;
end $$;
create schema kb_pilot;
revoke all on schema kb_pilot from public;
grant usage on schema kb_pilot to app_api;
create table kb_pilot.window_state (
  user_id uuid primary key,
  session_id uuid not null,
  source_app text not null check (source_app in ('com.kbstar.kbbank','com.kakaobank.channel','viva.republica.toss')),
  state text not null default 'ready' check (state in ('ready','running','closed')),
  armed_at timestamptz not null default clock_timestamp(),
  ends_at timestamptz not null,
  check (ends_at > armed_at and ends_at <= armed_at + interval '10 minutes')
);
revoke all on kb_pilot.window_state from public;
grant select, update(state) on kb_pilot.window_state to app_api;
alter table kb_pilot.window_state enable row level security;
create policy read_trial on kb_pilot.window_state for select to app_api
  using (user_id=nullif(current_setting('app.user_id',true),'')::uuid);
create policy progress_trial on kb_pilot.window_state for update to app_api
  using (user_id=nullif(current_setting('app.user_id',true),'')::uuid and state <> 'closed')
  with check (user_id=nullif(current_setting('app.user_id',true),'')::uuid and state in ('running','closed'));
commit;
