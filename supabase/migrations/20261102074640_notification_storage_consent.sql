-- 기존 동의 행은 보존한다. v1은 outdated로 조회되며 명시적 v2 재동의 전 INSERT 금지.
-- session은 서명 검증한 sid다. 본문에서 user/device 식별자를 받지 않는다.
create or replace function app_private.notification_consent_status(p_session uuid)
returns table(version integer,state text,"noticeVersion" text)
language plpgsql security definer set search_path='' as $$
declare item app_private.notification_consent%rowtype; owner_id uuid; installation uuid;
begin
  if not app_private.collector_session_valid(p_session,true) then
    raise exception 'COLLECTOR_SESSION_INVALID' using errcode='28000';
  end if;
  owner_id := nullif(current_setting('app.user_id',true),'')::uuid;
  select s.device_id into installation from app_private.auth_sessions s where s.id=p_session;
  select * into item from app_private.notification_consent c where c.user_id=owner_id and c.device_id=installation for share;
  if not app_private.collector_session_valid(p_session,false) then
    raise exception 'COLLECTOR_SESSION_INVALID' using errcode='28000';
  end if;
  return query select coalesce(item.version,0),case
    when item.version is null or item.version=0 then 'not_granted'
    when item.withdrawn_at is not null then 'withdrawn'
    when item.notice_version='notification-storage-v2' and item.accepted_at is not null then 'granted'
    else 'outdated' end, 'notification-storage-v2'::text;
end $$;

-- 현재 버전을 요구한다. 첫 철회도 version=1을 남겨 늦은 accept(version=0)를 차단한다.
create or replace function app_private.notification_consent_change(p_session uuid,p_expected integer,p_action text,p_notice text)
returns table(version integer,state text,"noticeVersion" text)
language plpgsql security definer set search_path='' as $$
declare item app_private.notification_consent%rowtype; owner_id uuid; installation uuid; at_time timestamptz;
begin
  if p_expected is null or p_expected<0 or p_action is null or p_action not in ('accept','withdraw')
    or (p_action='accept' and p_notice is distinct from 'notification-storage-v2')
    or (p_action='withdraw' and p_notice is not null) then
    raise exception 'COLLECTOR_INPUT_INVALID' using errcode='22023';
  end if;
  if not app_private.collector_session_valid(p_session,true) then
    raise exception 'COLLECTOR_SESSION_INVALID' using errcode='28000';
  end if;
  owner_id := nullif(current_setting('app.user_id',true),'')::uuid;
  select s.device_id into installation from app_private.auth_sessions s where s.id=p_session;
  insert into app_private.notification_consent(user_id,device_id) values(owner_id,installation) on conflict(user_id,device_id) do nothing;
  select * into item from app_private.notification_consent c where c.user_id=owner_id and c.device_id=installation for update;
  if not app_private.collector_session_valid(p_session,false) then
    raise exception 'COLLECTOR_SESSION_INVALID' using errcode='28000';
  end if;
  if item.version<>p_expected then raise exception 'COLLECTOR_VERSION_CONFLICT'; end if;
  if item.version=2147483647 then raise exception 'CONSENT_VERSION_EXHAUSTED'; end if;
  at_time := greatest(clock_timestamp(),item.updated_at);
  update app_private.notification_consent c set version=item.version+1,
    notice_version=case when p_action='accept' then p_notice else item.notice_version end,
    accepted_at=case when p_action='accept' then at_time else item.accepted_at end,
    withdrawn_at=case when p_action='withdraw' then at_time else null end, updated_at=at_time
    where c.user_id=owner_id and c.device_id=installation;
  return query select item.version+1,case when p_action='accept' then 'granted' else 'withdrawn' end,'notification-storage-v2'::text;
end $$;

-- 자동 INSERT와 같은 transaction에서만 사용한다. 잠금 순서 session→lease→consent.
create or replace function app_private.lock_notification_collector(p_session uuid,p_lease integer,p_consent integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare item app_private.notification_consent%rowtype; installation uuid;
begin
  if p_consent is null or p_consent<1 or not app_private.lock_active_collector(p_session,p_lease) then return false; end if;
  select s.device_id into installation from app_private.auth_sessions s where s.id=p_session;
  select * into item from app_private.notification_consent c
    where c.user_id=nullif(current_setting('app.user_id',true),'')::uuid and c.device_id=installation for share;
  return coalesce(item.version=p_consent and item.accepted_at is not null and item.withdrawn_at is null
    and item.notice_version='notification-storage-v2' and app_private.collector_session_valid(p_session,false),false);
end $$;

revoke all on function app_private.notification_consent_status(uuid),app_private.notification_consent_change(uuid,integer,text,text),
  app_private.lock_notification_collector(uuid,integer,integer) from public,anon,authenticated,service_role,app_session_bff,app_api;
grant execute on function app_private.notification_consent_status(uuid),app_private.notification_consent_change(uuid,integer,text,text),
  app_private.lock_notification_collector(uuid,integer,integer) to app_api;


-- 시험 출처를 은행으로 위장하지 않는다. 운영 수신은 기본 비활성이며 별도 서버 정책으로 제한한다.
do $$ begin
  if to_regclass('finance.notification_receipts') is not null then
    alter table finance.notification_receipts drop constraint notification_receipts_parser;
    alter table finance.notification_receipts add constraint notification_receipts_parser
      check(source_app in ('com.kbstar.kbbank','com.android.shell') and parser_version='kb-v1');
  end if;
end $$;
