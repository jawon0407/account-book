-- 중복 후보는 원장에 INSERT하지 않는다. 해소 전 금액이 추가 집계되지 않는다.
alter table finance.notification_receipts alter column transaction_id drop not null;
alter table finance.notification_receipts add column status text not null default 'stored'
 check(status in ('stored','linked','review','discarded'));
alter table finance.notification_receipts add constraint notification_receipt_state
 check((status in ('review','discarded'))=(transaction_id is null));
alter table finance.notification_receipts add column collector_session uuid;
alter table finance.notification_receipts add column match_key bytea check(match_key is null or octet_length(match_key)=32);
alter table finance.notification_receipts add column evidence_at timestamptz;
alter table finance.notification_receipts add column account_id uuid;
alter table finance.notification_receipts add column run_id uuid;
alter table finance.notification_receipts add column elapsed_ms bigint check(elapsed_ms between 0 and 9007199254740991);
alter table finance.notification_receipts add column hint3 bytea check(hint3 is null or octet_length(hint3)=32);
alter table finance.notification_receipts add column hint4 bytea check(hint4 is null or octet_length(hint4)=32);
alter table finance.notification_receipts drop constraint notification_receipts_parser;
alter table finance.notification_receipts add constraint notification_receipts_parser check
 (source_app ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(source_app)<=150 and
 parser_version in ('kb-v1','kakao-v1','toss-v1','financial-message-v1'));
grant insert(status,collector_session,match_key,evidence_at,account_id,run_id,elapsed_ms,hint3,hint4),
 update(status,transaction_id) on finance.notification_receipts to app_api;
create policy notification_receipts_resolve on finance.notification_receipts for update to app_api
 using(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user())
 with check(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user());
create index notification_receipts_matching on finance.notification_receipts(user_id,match_key,received_at) where match_key is not null;

create table finance.notification_review_candidates(
 user_id uuid not null, id uuid not null, collector_session uuid not null,
 proposed jsonb, possible_ids uuid[] not null, version bigint not null default 1,
 state text not null default 'pending', created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,id), foreign key(user_id,id) references finance.notification_receipts(user_id,event_id),
 check(version between 1 and 9007199254740991),check(cardinality(possible_ids) between 1 and 20),
 check(state in ('pending','same','separate','discarded')),
 check((state='pending')=(proposed is not null)),
 check(proposed is null or (jsonb_typeof(proposed)='object' and octet_length(proposed::text)<=4096))
);
alter table finance.notification_review_candidates enable row level security;
alter table finance.notification_review_candidates force row level security;
revoke all on finance.notification_review_candidates from public,anon,authenticated,service_role,app_session_bff,app_api;
grant select,insert(user_id,id,collector_session,proposed,possible_ids,state),update(proposed,state,possible_ids) on finance.notification_review_candidates to app_api;
create policy notification_candidates_owner on finance.notification_review_candidates for all to app_api
 using(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user())
 with check(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user());
create function finance.notification_candidate_version() returns trigger language plpgsql set search_path='' as $$
begin new.version:=old.version+1;return new;end $$;
revoke all on function finance.notification_candidate_version() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger notification_candidate_version before update on finance.notification_review_candidates for each row execute function finance.notification_candidate_version();
-- 철회는 해당 설치의 미해결 추출 사본을 정리하되 이미 저장한 원장 거래는 삭제하지 않는다.
create function app_private.withdraw_notification_candidates() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.withdrawn_at is not null then
  update finance.notification_review_candidates c set state='discarded',proposed=null
   where c.user_id=new.user_id and c.state='pending' and c.collector_session in
   (select s.id from app_private.auth_sessions s where s.user_id=new.user_id and s.device_id=new.device_id);
  update finance.notification_receipts r set status='discarded' where r.user_id=new.user_id and r.status='review'
   and exists(select 1 from finance.notification_review_candidates c where c.user_id=r.user_id and c.id=r.event_id and c.state='discarded');
 end if;return new;
end $$;
revoke all on function app_private.withdraw_notification_candidates() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger withdraw_notification_candidates after update on app_private.notification_consent for each row execute function app_private.withdraw_notification_candidates();
