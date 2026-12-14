-- 계좌별 기준 시점 잔액. 수입·지출 원장을 새로 만들지 않는다.
create table finance.account_opening_baselines (
 user_id uuid not null references "user".users(user_id) on delete cascade,
 account_id uuid not null,
 amount_krw bigint check(amount_krw between -9007199254740991 and 9007199254740991),
 reference_at timestamptz check(reference_at is null or isfinite(reference_at)),
 reference_on date check(reference_on is null or reference_on between date '0001-01-01' and date '9999-12-31'),
 time_zone text check(time_zone is null or char_length(time_zone) between 1 and 100),
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 updated_at timestamptz not null default clock_timestamp() check(isfinite(updated_at)),
 primary key(user_id,account_id),
 foreign key(account_id,user_id) references finance.accounts(id,user_id),
 check((amount_krw is null and reference_at is null and reference_on is null and time_zone is null)
    or (amount_krw is not null and reference_at is not null and reference_on is not null and time_zone is not null))
);
alter table finance.account_opening_baselines enable row level security;
alter table finance.account_opening_baselines force row level security;
revoke all on finance.account_opening_baselines from public,anon,authenticated,service_role,app_session_bff,app_api;
grant select on finance.account_opening_baselines to app_api;
grant insert(user_id,account_id,amount_krw,reference_at,reference_on,time_zone) on finance.account_opening_baselines to app_api;
grant update(amount_krw,reference_at,reference_on,time_zone) on finance.account_opening_baselines to app_api;
create policy opening_baseline_owner on finance.account_opening_baselines for all to app_api
 using(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user())
 with check(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user());
create function finance.guard_opening_baseline() returns trigger language plpgsql set search_path='' as $$
begin
 if TG_OP='UPDATE' then
  if new.user_id<>old.user_id or new.account_id<>old.account_id then
   raise exception 'BASELINE_IMMUTABLE_OWNER' using errcode='23514';
  end if;
  new.version:=old.version+1;
  new.updated_at:=greatest(clock_timestamp(),old.updated_at);
 end if;
 if new.time_zone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=new.time_zone) then
  raise exception 'BASELINE_TIME_ZONE_INVALID' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function finance.guard_opening_baseline() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger opening_baseline_guard before insert or update on finance.account_opening_baselines for each row execute function finance.guard_opening_baseline();
