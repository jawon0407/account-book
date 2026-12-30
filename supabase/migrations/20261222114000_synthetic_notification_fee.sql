-- No backfill. A receipt may reference one additional owner-scoped expense created by a synthetic test.
alter table finance.notification_receipts add column fee_transaction_id uuid;

alter table finance.notification_receipts
  add constraint notification_receipts_fee_transaction_fk
    foreign key(fee_transaction_id,user_id)
    references finance.transaction_history(id,user_id) on delete restrict,
  add constraint notification_receipts_fee_synthetic_only
    check(fee_transaction_id is null or (
      status='stored' and transaction_id is not null and fee_transaction_id<>transaction_id
      and source_app='com.android.shell' and parser_version='financial-message-v1'
    ));

create unique index notification_receipts_fee_transaction
  on finance.notification_receipts(fee_transaction_id,user_id)
  where fee_transaction_id is not null;

-- Keep this link immutable like the original receipt; no extra update/delete authority.
grant insert(fee_transaction_id) on finance.notification_receipts to app_api;
