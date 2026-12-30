-- Test provisioning only. A deployed migration must never provision this capability.
create table app_private.synthetic_notification_fee_fixture (
  singleton boolean primary key check (singleton),
  database_name name not null,
  purpose text not null
);

insert into app_private.synthetic_notification_fee_fixture
  values (true,current_database(),'notification-fee-disposable-v1');

revoke all on app_private.synthetic_notification_fee_fixture from public;
grant select on app_private.synthetic_notification_fee_fixture to app_api;
