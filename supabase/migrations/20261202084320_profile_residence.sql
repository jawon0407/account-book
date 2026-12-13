-- Apply atomically as the trusted migration owner. No backfill guesses a country from a timezone.
alter table "user".users
  add column residence_country text constraint profiles_residence_country check (residence_country ~ '^[A-Z]{2}$'),
  add column residence_required_at_signup boolean not null default false;
-- Existing profiles keep false. Future profiles receive true at INSERT, not when their mail is confirmed or they first sign in.
alter table "user".users alter column residence_required_at_signup set default true;
grant update(residence_country) on "user".users to app_api;

-- No email copy, no user-supplied UUID. The trusted API sets transaction-local app.user_id from the verified principal.
-- Direct auth.users SELECT is deliberately not granted to app_api. Re-read on each profile request.
create function "user".own_verified_email() returns text
language sql stable security definer set search_path='' as $$
  select u.email::text
    from auth.users u join "user".users p on p.user_id=u.id
    where u.id=nullif(current_setting('app.user_id',true),'')::uuid
      and p.deleted_at is null and u.email_confirmed_at <= statement_timestamp()
$$;
revoke all on function "user".own_verified_email() from public,anon,authenticated,service_role,app_session_bff,app_api;
grant execute on function "user".own_verified_email() to app_api;
