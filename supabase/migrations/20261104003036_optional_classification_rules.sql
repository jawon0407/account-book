create table finance.classification_rules (
 user_id uuid not null references "user".users(user_id) on delete cascade,
 id uuid not null, name text not null check(char_length(name) between 1 and 50 and name=btrim(name)),
 enabled boolean not null default false, kind text not null check(kind in ('income','expense')),
 category_id uuid not null, account_id uuid, source_app text,
 counterparties text[] not null check(cardinality(counterparties) between 1 and 10),
 min_amount bigint check(min_amount between 1 and 9007199254740991),
 max_amount bigint check(max_amount between 1 and 9007199254740991),
 weekdays integer[] not null default '{}' check(cardinality(weekdays)<=7 and weekdays <@ array[0,1,2,3,4,5,6]),
 start_time text, end_time text,
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 updated_at timestamptz not null default clock_timestamp(), primary key(user_id,id),
 foreign key(category_id,user_id,kind) references finance.transaction_categories(id,user_id,kind),
 foreign key(account_id,user_id) references finance.accounts(id,user_id),
 check(min_amount is null or max_amount is null or min_amount<=max_amount),
 check(source_app is null or (char_length(source_app)<=150 and source_app ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$')),
 check((start_time is null and end_time is null) or (start_time is not null and end_time is not null and start_time<>end_time and start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
);
alter table finance.classification_rules enable row level security;
alter table finance.classification_rules force row level security;
revoke all on finance.classification_rules from public,anon,authenticated,service_role,app_session_bff,app_api;
grant select on finance.classification_rules to app_api;
grant insert(user_id,id,name,enabled,kind,category_id,account_id,source_app,counterparties,min_amount,max_amount,weekdays,start_time,end_time) on finance.classification_rules to app_api;
grant update(name,enabled,kind,category_id,account_id,source_app,counterparties,min_amount,max_amount,weekdays,start_time,end_time) on finance.classification_rules to app_api;
create policy classification_rules_owner on finance.classification_rules for all to app_api
 using(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user())
 with check(user_id=nullif(current_setting('app.user_id',true),'')::uuid and "user".is_active_user());
create trigger classification_rule_version before update on finance.classification_rules for each row execute function finance.source_mapping_version();
create index classification_rules_owner_active on finance.classification_rules(user_id,kind) where enabled;
-- 보관 후 복원해도 규칙을 몰래 다시 켜지 않는다.
create function finance.disable_archived_category_rules() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.archived_at is null and new.archived_at is not null then
   update finance.classification_rules set enabled=false where user_id=new.user_id and category_id=new.id and enabled;
 end if; return new;
end $$;
revoke all on function finance.disable_archived_category_rules() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger category_rules_archive after update of archived_at on finance.transaction_categories for each row execute function finance.disable_archived_category_rules();
alter table finance.transaction_history
 add column classification_rule_id uuid,
 add column classification_rule_version bigint check(classification_rule_version between 1 and 9007199254740991),
 add constraint transaction_classification_pair check((classification_rule_id is null)=(classification_rule_version is null)),
 add constraint transaction_classification_rule_fk foreign key(user_id,classification_rule_id) references finance.classification_rules(user_id,id);
grant insert(classification_rule_id,classification_rule_version) on finance.transaction_history to app_api;
-- 사용자가 분류를 변경하면 현재 분류가 자동 지정인 것처럼 표시하지 않는다.
create function finance.clear_changed_classification() returns trigger language plpgsql set search_path='' as $$
begin
 if new.category_id is distinct from old.category_id then new.classification_rule_id:=null; new.classification_rule_version:=null; end if;
 return new;
end $$;
revoke all on function finance.clear_changed_classification() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger transaction_classification_edit before update of category_id on finance.transaction_history for each row execute function finance.clear_changed_classification();
