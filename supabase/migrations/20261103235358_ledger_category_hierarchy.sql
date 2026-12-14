-- Existing categories remain top-level; no transaction or category is deleted.
alter table finance.transaction_categories add column parent_id uuid;
alter table finance.transaction_categories add constraint categories_parent_binding
  foreign key(parent_id,user_id,kind) references finance.transaction_categories(id,user_id,kind);
alter table finance.transaction_categories add constraint categories_parent_not_self check(parent_id is null or parent_id<>id);
create index categories_parent on finance.transaction_categories(user_id,parent_id);
grant insert(parent_id) on finance.transaction_categories to app_api;

-- Hierarchy is chosen on creation. Reparenting is deliberately unavailable in v1.
-- Locking the parent serializes child creation against parent archival.
create function finance.guard_category_hierarchy() returns trigger
language plpgsql set search_path='' as $$
declare parent_row finance.transaction_categories%rowtype;
begin
  if TG_OP='UPDATE' and new.parent_id is distinct from old.parent_id then
    raise exception 'CATEGORY_PARENT_IMMUTABLE' using errcode='23514';
  end if;
  if new.parent_id is not null and (TG_OP='INSERT' or (old.archived_at is not null and new.archived_at is null)) then
    select * into parent_row from finance.transaction_categories
      where id=new.parent_id and user_id=new.user_id and kind=new.kind for update;
    if not found then raise exception 'CATEGORY_PARENT_INVALID' using errcode='23503'; end if;
    if parent_row.parent_id is not null or parent_row.archived_at is not null then
      raise exception 'CATEGORY_PARENT_UNAVAILABLE' using errcode='23514';
    end if;
  end if;
  if new.archived_at is not null and exists(select 1 from finance.transaction_categories
    where user_id=new.user_id and parent_id=new.id and archived_at is null) then
    raise exception 'CATEGORY_ACTIVE_CHILDREN' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function finance.guard_category_hierarchy() from public,anon,authenticated,service_role,app_session_bff,app_api;
create trigger categories_hierarchy before insert or update on finance.transaction_categories
for each row execute function finance.guard_category_hierarchy();
