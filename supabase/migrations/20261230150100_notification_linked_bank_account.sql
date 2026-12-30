-- Ordinary app_api updates still cannot change account_resolution directly.
-- The automatic KB link writes its receipt before this update and its review decision after it.
create function finance.resolve_linked_kb_notification_account() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists (
    select 1
    from finance.notification_receipts bank
    join finance.notification_receipts relay
      on relay.user_id=bank.user_id and relay.transaction_id=bank.transaction_id
      and relay.collector_session=bank.collector_session
      and relay.payment_instrument=bank.payment_instrument and relay.match_key=bank.match_key
    where bank.user_id=old.user_id and bank.transaction_id=old.id
      and bank.status='linked' and bank.source_app='com.kbstar.kbbank' and bank.parser_version='kb-v1'
      and bank.payment_instrument='kb-check-card' and bank.account_id=new.account_id
      -- The production writer performs the insert and update in one BEGIN, without a savepoint.
      and bank.xmin=pg_catalog.pg_current_xact_id()::xid
      and bank.created_at>=pg_catalog.transaction_timestamp()
      and relay.status='stored' and relay.source_app='viva.republica.toss' and relay.parser_version='toss-v1'
      and relay.account_id is null
      and not exists (
        select 1 from finance.notification_review_candidates decided
        where decided.user_id=bank.user_id and decided.id=bank.event_id
      )
  ) then
    new.account_resolution:='matched';
  end if;
  return new;
end $$;
revoke all on function finance.resolve_linked_kb_notification_account()
  from public,anon,authenticated,service_role,app_session_bff,app_api;

create trigger resolve_linked_kb_notification_account
before update of account_id on finance.transaction_history
for each row when (old.version=1 and old.kind='expense' and old.deleted_at is null
  and old.account_id is null and old.account_resolution='no_match' and new.account_id is not null)
execute function finance.resolve_linked_kb_notification_account();
