-- Owned by the migration role. No new grants to auth.users or the financial API.
-- Runtime requires the BFF keyring (including old keys) to decrypt a registered name.
alter table "user".users add column native_signup_profile_eligible boolean not null default false;

create table app_private.native_registration (
  ticket uuid primary key,
  user_id uuid unique references auth.users(id) on delete cascade,
  email_digest bytea,
  sealed_name jsonb not null check (jsonb_typeof(sealed_name) = 'object'),
  pending_nickname text check (length(pending_nickname) between 1 and 50 and pending_nickname=btrim(pending_nickname)),
  expires_at timestamptz not null,
  check ((user_id is null and email_digest is not null and octet_length(email_digest)=32 and pending_nickname is not null)
      or (user_id is not null and email_digest is null))
);
create index native_registration_expiry on app_private.native_registration(expires_at) where user_id is null;
alter table app_private.native_registration enable row level security;
alter table app_private.native_registration force row level security;
revoke all on app_private.native_registration from public,anon,authenticated,service_role,app_session_bff,app_api;

create function app_private.stage_native_registration(p_ticket uuid,p_email text,p_nickname text,p_sealed jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_email is null or length(p_email) not between 3 and 254 or p_nickname is null
    or p_sealed is null or p_sealed->>'version' is distinct from '1' then
    raise exception 'REGISTRATION_INPUT_INVALID' using errcode='22023';
  end if;
  delete from app_private.native_registration where ticket in
    (select ticket from app_private.native_registration where user_id is null and expires_at<=clock_timestamp()
       order by expires_at limit 500 for update skip locked);
  insert into app_private.native_registration(ticket,email_digest,pending_nickname,sealed_name,expires_at)
    values(p_ticket,sha256(convert_to(lower(p_email),'UTF8')),p_nickname,p_sealed,clock_timestamp()+interval '15 minutes');
end $$;

-- Supabase metadata transports only an opaque ticket; it is never the source of an identity or authorization claim.
-- A valid ticket is consumed exactly once by the actual owner INSERT, never by a metadata update or repeat signup.
-- The trigger name sorts AFTER the existing profile bootstrap trigger.
create function app_private.claim_native_registration() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_ticket text := new.raw_user_meta_data->>'account_book_registration'; v_nickname text;
begin
  if tg_op='INSERT' then
    if v_ticket is null then return new; end if;
    if v_ticket !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'REGISTRATION_TICKET_INVALID' using errcode='22023';
    end if;
    update app_private.native_registration set user_id=new.id,email_digest=null
      where ticket=v_ticket::uuid and user_id is null and expires_at>clock_timestamp()
        and email_digest=sha256(convert_to(lower(new.email),'UTF8'));
    if not found then raise exception 'REGISTRATION_TICKET_INVALID' using errcode='22023'; end if;
  end if;
  if new.email_confirmed_at is not null then
    select pending_nickname into v_nickname from app_private.native_registration where user_id=new.id for update;
    if v_nickname is not null then
      update "user".users set nickname=v_nickname,native_signup_profile_eligible=true
        where user_id=new.id and deleted_at is null;
      if not found then raise exception 'REGISTRATION_PROFILE_UNAVAILABLE'; end if;
      update app_private.native_registration set pending_nickname=null where user_id=new.id;
    end if;
  end if;
  return new;
end $$;
create trigger account_book_verified_native_registration after insert or update of email_confirmed_at on auth.users
  for each row execute function app_private.claim_native_registration();

-- App withdrawal is irreversible. Erase the sealed recovery name without waiting for provider hard deletion.
create function app_private.erase_withdrawn_native_registration() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from app_private.native_registration where user_id=new.user_id;
  return new;
end $$;
create trigger erase_withdrawn_native_registration after update of deleted_at on "user".users
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function app_private.erase_withdrawn_native_registration();

-- Restrict unverified/deleted owners before returning either the legacy or sealed-name policy.
-- A missing/corrupt registry row for an eligible named profile may never downgrade to email-only.
create function app_private.native_recovery_identity(p_email text)
returns table(policy text,ticket uuid,sealed jsonb)
language sql stable security definer set search_path='' as $$
  select case when r.user_id is null then 'legacy' else 'named' end,r.ticket,r.sealed_name
  from auth.users u join "user".users p on p.user_id=u.id
  left join app_private.native_registration r on r.user_id=u.id
  where lower(u.email)=lower(p_email) and u.email_confirmed_at is not null and p.deleted_at is null
    and ((r.user_id is null and not p.native_signup_profile_eligible)
      or (r.user_id is not null and p.native_signup_profile_eligible and r.pending_nickname is null))
$$;
revoke all on function app_private.stage_native_registration(uuid,text,text,jsonb),
  app_private.claim_native_registration(),app_private.erase_withdrawn_native_registration(),app_private.native_recovery_identity(text)
  from public,anon,authenticated,service_role,app_session_bff,app_api;
grant execute on function app_private.stage_native_registration(uuid,text,text,jsonb),
  app_private.native_recovery_identity(text) to app_session_bff;
