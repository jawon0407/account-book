-- App proof and browser proof are separate. Provider material is AES-GCM encrypted by the BFF.
create table app_private.native_entry_flows (
  id uuid primary key,
  purpose text not null check (purpose in ('sign_up','recovery','oauth')),
  provider text check (provider in ('google','kakao','naver')),
  device_id uuid not null,
  challenge text not null check (challenge ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'),
  return_state text not null check (return_state ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'),
  phase text not null check (phase in ('pending','browsing','exchanging','ready','consumed')),
  encrypted_payload jsonb not null check (jsonb_typeof(encrypted_payload)='object'),
  launch_hash bytea check (octet_length(launch_hash)=32),
  browser_hash bytea check (octet_length(browser_hash)=32),
  code_hash bytea check (octet_length(code_hash)=32),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  check (expires_at>created_at and expires_at<=created_at+interval '16 minutes'),
  check ((purpose='oauth')=(provider is not null)),
  check (phase<>'browsing' or (purpose='oauth' and browser_hash is not null)),
  check ((phase='ready')=(code_hash is not null))
);
create index native_entry_flows_expiry on app_private.native_entry_flows(expires_at);
revoke all on app_private.native_entry_flows from public, anon, authenticated, service_role, app_api;
grant select, insert, update, delete on app_private.native_entry_flows to app_session_bff;
alter table app_private.native_entry_flows enable row level security;
alter table app_private.native_entry_flows force row level security;
create policy native_entry_bff on app_private.native_entry_flows to app_session_bff using (true) with check (true);
