-- Private BFF-only display check. The digest authenticates; expected scope can only narrow a match.
-- The BFF cannot read collector/consent or managed auth tables directly. Do not widen those grants.
do $$ begin
  if current_user in ('app_api','app_session_bff','anon','authenticated','service_role')
    or not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)) then
    raise exception 'REMINDER_OWNER_UNSAFE';
  end if;
end $$;

create function app_private.reminder_allowed(p_digest bytea,p_user uuid,p_device uuid,p_lease integer,p_consent integer)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from app_private.auth_sessions s
    join auth.sessions provider on provider.id=s.supabase_session_id and provider.user_id=s.user_id
    join auth.users u on u.id=s.user_id
    join "user".users profile on profile.user_id=s.user_id and profile.deleted_at is null
    join app_private.collector_state lease on lease.user_id=s.user_id and lease.active_session_id=s.id
    join app_private.notification_consent c on c.user_id=s.user_id and c.device_id=s.device_id
    where s.selector_hash=p_digest and s.client_channel='android' and s.user_id=p_user and s.device_id=p_device
      and s.revoked_at is null and s.revocation_pending_at is null
      and s.created_at <= s.last_seen_at and s.last_seen_at <= statement_timestamp()
      and s.last_seen_at > statement_timestamp()-interval '168 hours'
      and s.absolute_expires_at > statement_timestamp() and s.absolute_expires_at <= s.created_at+interval '720 hours'
      and (provider.not_after is null or provider.not_after > statement_timestamp())
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= statement_timestamp())
      and p_lease>0 and lease.version=p_lease and p_consent>0 and c.version=p_consent
      and c.withdrawn_at is null and c.accepted_at is not null and c.notice_version='notification-background-v4'
  );
$$;
revoke all on function app_private.reminder_allowed(bytea,uuid,uuid,integer,integer)
  from public,anon,authenticated,service_role,app_api,app_session_bff;
grant execute on function app_private.reminder_allowed(bytea,uuid,uuid,integer,integer) to app_session_bff;
