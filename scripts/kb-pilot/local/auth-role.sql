-- First boot of this RAM-only cluster. No application role can own auth tables.
\set ON_ERROR_STOP on
\getenv auth_password TRIAL_AUTH_SECRET
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create role supabase_auth_admin login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password :'auth_password';
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path=auth,public;
revoke create on schema public from public;
