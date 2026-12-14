create table finance.notification_source_mappings (
  user_id uuid not null references "user".users(user_id) on delete cascade,
  id uuid not null, source_app text not null, parser_version text not null,
  account_suffix text, account_id uuid not null, enabled boolean not null default false,
  version bigint not null default 1 check(version between 1 and 9007199254740991),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,id),
  foreign key(account_id,user_id) references finance.accounts(id,user_id),
  check(source_app ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(source_app)<=150),
  check(parser_version in ('kb-v1','kakao-v1','toss-v1','financial-message-v1')),
  check(account_suffix is null or account_suffix ~ '^[0-9]{3,4}$')
);
alter table finance.notification_source_mappings enable row level security;
alter table finance.notification_source_mappings force row level security;
revoke all on finance.notification_source_mappings from public,anon,authenticated,service_role,app_session_bff,app_api;
grant select on finance.notification_source_mappings to app_api;
grant insert(user_id,id,source_app,parser_version,account_suffix,account_id,enabled) on finance.notification_source_mappings to app_api;
grant update(source_app,parser_version,account_suffix,account_id,enabled) on finance.notification_source_mappings to app_api;
create function finance.source_mapping_version() returns trigger language plpgsql set search_path='' as $$
begin
  new.version:=old.version+1; new.updated_at:=clock_timestamp(); return new;
end $$;
revoke all on function finance.source_mapping_version() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger source_mapping_version before update on finance.notification_source_mappings for each row execute function finance.source_mapping_version();
create policy source_mappings_owner on finance.notification_source_mappings for all to app_api
  using(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user())
  with check(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user());
create index source_mappings_match on finance.notification_source_mappings(user_id,source_app,parser_version,account_suffix) where enabled;
alter table finance.transaction_history add column account_resolution text
  check(account_resolution is null or account_resolution in ('matched','no_match','ambiguous','archived'));
grant insert(account_resolution) on finance.transaction_history to app_api;
