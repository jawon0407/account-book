-- Existing movements remain income/expense. Relationships never manufacture counterpart movements.
create table finance.transfer_links (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
 expense_transaction_id uuid not null, income_transaction_id uuid not null,
 principal_krw bigint not null check(principal_krw between 1 and 9007199254740991),
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 deleted_at timestamptz, unlinked_at timestamptz,
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 unique(id,user_id), check(expense_transaction_id<>income_transaction_id),
 foreign key(expense_transaction_id,user_id) references finance.transaction_history(id,user_id),
 foreign key(income_transaction_id,user_id) references finance.transaction_history(id,user_id),
 check(deleted_at is null or unlinked_at is null),
 check(isfinite(created_at) and isfinite(updated_at) and updated_at>=created_at and (deleted_at is null or (isfinite(deleted_at) and deleted_at>=created_at)) and (unlinked_at is null or (isfinite(unlinked_at) and unlinked_at>=created_at)))
);
create unique index transfer_links_expense on finance.transfer_links(user_id,expense_transaction_id) where unlinked_at is null;
create unique index transfer_links_income on finance.transfer_links(user_id,income_transaction_id) where unlinked_at is null;
create table finance.purchase_groups (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
 title text not null check(title=btrim(title) and char_length(title) between 1 and 100),
 excess_compensation_confirmed boolean not null default false,
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 deleted_at timestamptz, unlinked_at timestamptz,
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 unique(id,user_id), check(deleted_at is null or unlinked_at is null),
 check(isfinite(created_at) and isfinite(updated_at) and updated_at>=created_at and (deleted_at is null or (isfinite(deleted_at) and deleted_at>=created_at)) and (unlinked_at is null or (isfinite(unlinked_at) and unlinked_at>=created_at)))
);
create table finance.purchase_group_members (
 user_id uuid not null, purchase_group_id uuid not null, transaction_id uuid not null,
 primary key(purchase_group_id,transaction_id,user_id), unique(transaction_id,user_id),
 foreign key(purchase_group_id,user_id) references finance.purchase_groups(id,user_id),
 foreign key(transaction_id,user_id) references finance.transaction_history(id,user_id)
);
create table finance.refund_allocations (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, purchase_group_id uuid not null,
 expense_transaction_id uuid not null, income_transaction_id uuid not null,
 amount_krw bigint not null check(amount_krw between 1 and 9007199254740991),
 component text check(component in ('refund','compensation')),
 check(expense_transaction_id<>income_transaction_id),
 foreign key(purchase_group_id,expense_transaction_id,user_id) references finance.purchase_group_members(purchase_group_id,transaction_id,user_id),
 foreign key(purchase_group_id,income_transaction_id,user_id) references finance.purchase_group_members(purchase_group_id,transaction_id,user_id)
);
create unique index refund_allocation_component on finance.refund_allocations(user_id,purchase_group_id,expense_transaction_id,income_transaction_id,coalesce(component,'unspecified'));
create index refund_allocations_income on finance.refund_allocations(user_id,income_transaction_id);
create table finance.transaction_trash_batches (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
 deleted_at timestamptz not null default clock_timestamp(), restored_at timestamptz,
 version bigint not null default 1 check(version between 1 and 9007199254740991),
 transfer_link_id uuid, purchase_group_id uuid, relation_version bigint check(relation_version between 1 and 9007199254740991),
 unique(id,user_id),
 foreign key(transfer_link_id,user_id) references finance.transfer_links(id,user_id),
 foreign key(purchase_group_id,user_id) references finance.purchase_groups(id,user_id),
 check(num_nonnulls(transfer_link_id,purchase_group_id)<=1),
 check((relation_version is null)=(transfer_link_id is null and purchase_group_id is null)),
 check(isfinite(deleted_at) and (restored_at is null or (isfinite(restored_at) and restored_at>=deleted_at and restored_at<deleted_at+interval '30 days')))
);
create unique index trash_active_transfer on finance.transaction_trash_batches(user_id,transfer_link_id) where restored_at is null;
create unique index trash_active_purchase on finance.transaction_trash_batches(user_id,purchase_group_id) where restored_at is null;
create index trash_owner_time on finance.transaction_trash_batches(user_id,deleted_at desc,id) where restored_at is null;
create table finance.transaction_trash_items (
 user_id uuid not null, batch_id uuid not null, transaction_id uuid not null,
 deleted_version bigint not null check(deleted_version between 1 and 9007199254740991),
 primary key(batch_id,transaction_id,user_id),
 foreign key(batch_id,user_id) references finance.transaction_trash_batches(id,user_id),
 foreign key(transaction_id,user_id) references finance.transaction_history(id,user_id)
);
create index trash_items_transaction on finance.transaction_trash_items(user_id,transaction_id);

-- Existing ordinary soft-deletes gain individual recovery records without altering IDs or dates.
do $$ declare item record; batch uuid; begin
 for item in select id,user_id,deleted_at,version from finance.transaction_history where deleted_at is not null and kind in ('income','expense') loop
  insert into finance.transaction_trash_batches(user_id,deleted_at) values(item.user_id,item.deleted_at) returning id into batch;
  insert into finance.transaction_trash_items(user_id,batch_id,transaction_id,deleted_version) values(item.user_id,batch,item.id,item.version);
 end loop;
end $$;

-- Invoker functions retain RLS. No Data API, session BFF, or service_role access is added.
do $$ declare tbl text; begin
 foreach tbl in array array['transfer_links','purchase_groups','purchase_group_members','refund_allocations','transaction_trash_batches','transaction_trash_items'] loop
  execute format('alter table finance.%I enable row level security',tbl);
  execute format('alter table finance.%I force row level security',tbl);
  execute format('revoke all on finance.%I from public,anon,authenticated,service_role,app_session_bff,app_api',tbl);
  execute format('grant select on finance.%I to app_api',tbl);
  execute format('create policy %I on finance.%I for all to app_api using(user_id=nullif(current_setting(''app.user_id'',true),'''')::uuid and "user".is_active_user()) with check(user_id=nullif(current_setting(''app.user_id'',true),'''')::uuid and "user".is_active_user())',tbl||'_owner',tbl);
 end loop;
end $$;
grant insert(user_id,expense_transaction_id,income_transaction_id,principal_krw) on finance.transfer_links to app_api;
grant update(deleted_at,unlinked_at) on finance.transfer_links to app_api;
grant insert(user_id,title,excess_compensation_confirmed) on finance.purchase_groups to app_api;
grant update(title,excess_compensation_confirmed,deleted_at,unlinked_at) on finance.purchase_groups to app_api;
grant insert(user_id,purchase_group_id,transaction_id),delete on finance.purchase_group_members to app_api;
grant insert(user_id,purchase_group_id,expense_transaction_id,income_transaction_id,amount_krw,component),delete on finance.refund_allocations to app_api;
grant insert(user_id,transfer_link_id,purchase_group_id,relation_version) on finance.transaction_trash_batches to app_api;
grant update(restored_at) on finance.transaction_trash_batches to app_api;
grant insert(user_id,batch_id,transaction_id,deleted_version) on finance.transaction_trash_items to app_api;

-- Every relation mutation uses owner -> sorted transaction locks, also for direct SQL callers.
create function finance.lock_relation_owner() returns trigger language plpgsql set search_path='' as $$
declare owner_id uuid; ids uuid[]; group_key uuid; begin
 owner_id:=case when TG_OP='DELETE' then old.user_id else new.user_id end;
 perform user_id from "user".users where user_id=owner_id for update;
 if TG_TABLE_NAME='transfer_links' then
  ids:=array[new.expense_transaction_id,new.income_transaction_id];
 elsif TG_TABLE_NAME in ('purchase_group_members','transaction_trash_items') then
  ids:=array[case when TG_OP='DELETE' then old.transaction_id else new.transaction_id end];
 elsif TG_TABLE_NAME='refund_allocations' then
  ids:=case when TG_OP='DELETE' then array[old.expense_transaction_id,old.income_transaction_id] else array[new.expense_transaction_id,new.income_transaction_id] end;
 end if;
 if ids is not null then perform id from finance.transaction_history where user_id=owner_id and id=any(ids) order by id for update; end if;
 if TG_TABLE_NAME in ('purchase_group_members','refund_allocations') then
  group_key:=case when TG_OP='DELETE' then old.purchase_group_id else new.purchase_group_id end;
  if exists(select 1 from finance.purchase_groups where user_id=owner_id and id=group_key and (deleted_at is not null or unlinked_at is not null)) then
   raise exception 'PURCHASE_MEMBERS_IMMUTABLE' using errcode='23514';
  end if;
 end if;
 if TG_OP='DELETE' then return old; end if; return new;
end $$;
create function finance.guard_relation_header() returns trigger language plpgsql set search_path='' as $$
begin
 if new.id is distinct from old.id or new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at or old.unlinked_at is not null then
  raise exception 'RELATION_IMMUTABLE' using errcode='23514';
 end if;
 if TG_TABLE_NAME='transfer_links' then
  if new.expense_transaction_id is distinct from old.expense_transaction_id or new.income_transaction_id is distinct from old.income_transaction_id or new.principal_krw is distinct from old.principal_krw then
   raise exception 'RELATION_IMMUTABLE' using errcode='23514';
  end if;
 end if;
 if old.deleted_at is not null and (new.deleted_at is not null or (to_jsonb(new)-array['version','updated_at','deleted_at']) is distinct from (to_jsonb(old)-array['version','updated_at','deleted_at'])) then
  raise exception 'RELATION_TRASH_IMMUTABLE' using errcode='23514';
 end if;
 new.version:=old.version+1; new.updated_at:=greatest(clock_timestamp(),old.updated_at); return new;
end $$;
create function finance.guard_trash_batch() returns trigger language plpgsql set search_path='' as $$
begin
 if (to_jsonb(new)-array['version','restored_at']) is distinct from (to_jsonb(old)-array['version','restored_at']) or old.restored_at is not null
    or new.restored_at is null or clock_timestamp()>=old.deleted_at+interval '30 days' then
  raise exception 'TRASH_RESTORE_CONFLICT' using errcode='23514';
 end if;
 new.restored_at:=clock_timestamp(); new.version:=old.version+1; return new;
end $$;

create function finance.validate_transfer_link(link_id uuid, owner_id uuid) returns void language plpgsql set search_path='' as $$
declare link finance.transfer_links%rowtype; debit finance.transaction_history%rowtype; credit finance.transaction_history%rowtype; begin
 select * into link from finance.transfer_links where id=link_id and user_id=owner_id;
 if not found or link.unlinked_at is not null then return; end if;
 select * into debit from finance.transaction_history where id=link.expense_transaction_id and user_id=owner_id;
 select * into credit from finance.transaction_history where id=link.income_transaction_id and user_id=owner_id;
 if debit.id is null or credit.id is null or debit.kind<>'expense' or credit.kind<>'income' or debit.account_id is null or credit.account_id is null
    or debit.account_id=credit.account_id or link.principal_krw<>credit.amount_krw or link.principal_krw>debit.amount_krw
    or debit.deleted_at is distinct from link.deleted_at or credit.deleted_at is distinct from link.deleted_at
    or exists(select 1 from finance.purchase_group_members where user_id=owner_id and transaction_id in (debit.id,credit.id)) then
  raise exception 'TRANSFER_LINK_INVALID' using errcode='23514';
 end if;
end $$;
create function finance.validate_purchase_group(group_id uuid, owner_id uuid) returns void language plpgsql set search_path='' as $$
declare header finance.purchase_groups%rowtype; member_count bigint; spent numeric; allocated numeric; begin
 select * into header from finance.purchase_groups where id=group_id and user_id=owner_id;
 if not found then return; end if;
 select count(*),sum(case when t.kind='expense' then t.amount_krw else 0 end) into member_count,spent
 from finance.purchase_group_members m join finance.transaction_history t on (t.id,t.user_id)=(m.transaction_id,m.user_id) where m.user_id=owner_id and m.purchase_group_id=group_id;
 if header.unlinked_at is not null then
  if member_count<>0 then raise exception 'PURCHASE_UNLINK_MEMBERS' using errcode='23514'; end if; return;
 end if;
 if member_count not between 1 and 100 or coalesce(spent,0)<=0 or exists(
  select 1 from finance.purchase_group_members m join finance.transaction_history t on (t.id,t.user_id)=(m.transaction_id,m.user_id)
  where m.user_id=owner_id and m.purchase_group_id=group_id and (t.kind not in ('expense','income') or t.deleted_at is distinct from header.deleted_at
   or exists(select 1 from finance.transfer_links l where l.user_id=owner_id and l.unlinked_at is null and t.id in (l.expense_transaction_id,l.income_transaction_id)))) then
  raise exception 'PURCHASE_MEMBERS_INVALID' using errcode='23514';
 end if;
 if (select count(*) from finance.refund_allocations where user_id=owner_id and purchase_group_id=group_id)>500 or exists(
  select 1 from finance.refund_allocations a join finance.transaction_history e on (e.id,e.user_id)=(a.expense_transaction_id,a.user_id)
  join finance.transaction_history i on (i.id,i.user_id)=(a.income_transaction_id,a.user_id)
  where a.user_id=owner_id and a.purchase_group_id=group_id and (e.kind<>'expense' or i.kind<>'income')) then
  raise exception 'REFUND_ENDPOINTS_INVALID' using errcode='23514';
 end if;
 if exists(select 1 from finance.refund_allocations a join finance.transaction_history i on (i.id,i.user_id)=(a.income_transaction_id,a.user_id)
  where a.user_id=owner_id and a.purchase_group_id=group_id group by i.id,i.amount_krw having sum(a.amount_krw)>i.amount_krw) then
  raise exception 'REFUND_INCOME_EXCEEDED' using errcode='23514';
 end if;
 select coalesce(sum(amount_krw),0) into allocated from finance.refund_allocations where user_id=owner_id and purchase_group_id=group_id;
 if allocated>spent and not header.excess_compensation_confirmed then raise exception 'REFUND_COMPENSATION_UNCONFIRMED' using errcode='23514'; end if;
end $$;
create function finance.validate_trash_batch(batch_key uuid, owner_id uuid) returns void language plpgsql set search_path='' as $$
declare batch finance.transaction_trash_batches%rowtype; members uuid[]; related uuid[]; relation_deleted timestamptz; relation_current_version bigint; relation_unlinked timestamptz; begin
 select * into batch from finance.transaction_trash_batches where id=batch_key and user_id=owner_id;
 if not found then return; end if;
 select array_agg(transaction_id order by transaction_id) into members from finance.transaction_trash_items where user_id=owner_id and batch_id=batch_key;
 if coalesce(cardinality(members),0) not between 1 and 100 or exists(
  select 1 from finance.transaction_trash_items x join finance.transaction_history t on (t.id,t.user_id)=(x.transaction_id,x.user_id)
  where x.user_id=owner_id and x.batch_id=batch_key and (t.kind not in ('expense','income') or
   (batch.restored_at is null and (t.deleted_at is distinct from batch.deleted_at or t.version<>x.deleted_version)) or
   (batch.restored_at is not null and (t.deleted_at is not null or t.version<>x.deleted_version+1)))) then
  raise exception 'TRASH_SCOPE_INVALID' using errcode='23514';
 end if;
 if batch.transfer_link_id is not null then
  select array(select unnest(array[l.expense_transaction_id,l.income_transaction_id]) order by 1),l.deleted_at,l.version,l.unlinked_at
   into related,relation_deleted,relation_current_version,relation_unlinked from finance.transfer_links l where l.user_id=owner_id and l.id=batch.transfer_link_id;
 elsif batch.purchase_group_id is not null then
  select array(select transaction_id from finance.purchase_group_members where user_id=owner_id and purchase_group_id=batch.purchase_group_id order by transaction_id),p.deleted_at,p.version,p.unlinked_at
   into related,relation_deleted,relation_current_version,relation_unlinked from finance.purchase_groups p where p.user_id=owner_id and p.id=batch.purchase_group_id;
 else
  related:=members;
  if cardinality(members)<>1 or exists(select 1 from finance.purchase_group_members where user_id=owner_id and transaction_id=any(members))
   or exists(select 1 from finance.transfer_links where user_id=owner_id and unlinked_at is null and (expense_transaction_id=any(members) or income_transaction_id=any(members))) then
   raise exception 'TRASH_RELATION_REQUIRED' using errcode='23514';
  end if;
 end if;
 if members is distinct from related or (batch.relation_version is not null and (relation_unlinked is not null or
  (batch.restored_at is null and (relation_deleted is distinct from batch.deleted_at or relation_current_version<>batch.relation_version)) or
  (batch.restored_at is not null and (relation_deleted is not null or relation_current_version<>batch.relation_version+1)))) then
  raise exception 'TRASH_RELATION_CONFLICT' using errcode='23514';
 end if;
end $$;

create function finance.check_relation_constraint() returns trigger language plpgsql set search_path='' as $$
declare owner_id uuid; target uuid; item record; begin
 owner_id:=case when TG_OP='DELETE' then old.user_id else new.user_id end;
 if TG_TABLE_NAME='transfer_links' then perform finance.validate_transfer_link(new.id,owner_id);
 elsif TG_TABLE_NAME='purchase_groups' then perform finance.validate_purchase_group(new.id,owner_id);
 elsif TG_TABLE_NAME in ('purchase_group_members','refund_allocations') then
  target:=case when TG_OP='DELETE' then old.purchase_group_id else new.purchase_group_id end;
  perform finance.validate_purchase_group(target,owner_id);
 elsif TG_TABLE_NAME='transaction_trash_batches' then perform finance.validate_trash_batch(new.id,owner_id);
 elsif TG_TABLE_NAME='transaction_trash_items' then perform finance.validate_trash_batch(new.batch_id,owner_id);
 elsif TG_TABLE_NAME='transaction_history' then
  for item in select id from finance.transfer_links where user_id=owner_id and unlinked_at is null and new.id in (expense_transaction_id,income_transaction_id) loop perform finance.validate_transfer_link(item.id,owner_id); end loop;
  for item in select purchase_group_id as id from finance.purchase_group_members where user_id=owner_id and transaction_id=new.id loop perform finance.validate_purchase_group(item.id,owner_id); end loop;
  for item in select b.id from finance.transaction_trash_batches b join finance.transaction_trash_items x on (x.batch_id,x.user_id)=(b.id,b.user_id)
   where b.user_id=owner_id and x.transaction_id=new.id and b.restored_at is null loop perform finance.validate_trash_batch(item.id,owner_id); end loop;
 end if; return null;
end $$;

-- Existing financial edits cannot invalidate a live or recoverable relationship.
create function finance.guard_linked_transaction() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.kind,new.amount_krw,new.account_id) is distinct from (old.kind,old.amount_krw,old.account_id) and
  (exists(select 1 from finance.purchase_group_members where user_id=old.user_id and transaction_id=old.id) or
   exists(select 1 from finance.transfer_links where user_id=old.user_id and unlinked_at is null and old.id in (expense_transaction_id,income_transaction_id))) then
  raise exception 'LINKED_TRANSACTION_FINANCIAL_EDIT' using errcode='23514';
 end if;
 return new;
end $$;
-- Permit only a batch-bound, in-deadline undelete with all original non-version fields preserved.
create or replace function finance.guard_update() returns trigger language plpgsql set search_path='' as $$
begin
 if new.id is distinct from old.id or new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at then raise exception 'LEDGER_IMMUTABLE_FIELD' using errcode='23514'; end if;
 if TG_TABLE_NAME='transaction_history' then
  if old.kind not in ('income','expense') or new.kind not in ('income','expense') then raise exception 'TRANSACTION_IMMUTABLE_KIND' using errcode='23514'; end if;
  if old.deleted_at is not null and (new.deleted_at is not null or (to_jsonb(new)-array['version','updated_at','deleted_at']) is distinct from (to_jsonb(old)-array['version','updated_at','deleted_at']) or not exists(
   select 1 from finance.transaction_trash_batches b join finance.transaction_trash_items x on (x.batch_id,x.user_id)=(b.id,b.user_id)
   where b.user_id=old.user_id and x.transaction_id=old.id and x.deleted_version=old.version and b.deleted_at=old.deleted_at and b.restored_at is not null and clock_timestamp()<b.deleted_at+interval '30 days')) then
   raise exception 'TRANSACTION_RESTORE_INVALID' using errcode='23514';
  end if;
 elsif new.kind is distinct from old.kind then raise exception 'LEDGER_IMMUTABLE_KIND' using errcode='23514'; end if;
 new.version:=old.version+1; new.updated_at:=greatest(clock_timestamp(),old.updated_at); return new;
end $$;
do $$ declare tbl text; begin
 foreach tbl in array array['transfer_links','purchase_groups','purchase_group_members','refund_allocations','transaction_trash_batches','transaction_trash_items'] loop
  execute format('create trigger relation_owner_lock before insert or update or delete on finance.%I for each row execute function finance.lock_relation_owner()',tbl);
  execute format('create constraint trigger relation_integrity after insert or update or delete on finance.%I deferrable initially deferred for each row execute function finance.check_relation_constraint()',tbl);
 end loop;
end $$;
create trigger relation_header_version before update on finance.transfer_links for each row execute function finance.guard_relation_header();
create trigger relation_header_version before update on finance.purchase_groups for each row execute function finance.guard_relation_header();
create trigger trash_batch_version before update on finance.transaction_trash_batches for each row execute function finance.guard_trash_batch();
create trigger transaction_relation_guard before update on finance.transaction_history for each row execute function finance.guard_linked_transaction();
create constraint trigger transaction_relation_integrity after update on finance.transaction_history deferrable initially deferred for each row execute function finance.check_relation_constraint();
revoke all on function finance.lock_relation_owner(),finance.guard_relation_header(),finance.guard_trash_batch(),finance.validate_transfer_link(uuid,uuid),finance.validate_purchase_group(uuid,uuid),finance.validate_trash_batch(uuid,uuid),finance.check_relation_constraint(),finance.guard_linked_transaction() from public,anon,authenticated,service_role,app_session_bff,app_api;
-- Constraint trigger invokes the validators as the already RLS-bound caller.
grant execute on function finance.validate_transfer_link(uuid,uuid),finance.validate_purchase_group(uuid,uuid),finance.validate_trash_batch(uuid,uuid) to app_api;
