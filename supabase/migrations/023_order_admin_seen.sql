-- Track which orders an admin has already looked at. Existing orders are marked seen
-- so the Orders badge only counts orders created after this change.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'admin_seen_at'
  ) then
    alter table orders add column admin_seen_at timestamptz;
    update orders
    set admin_seen_at = coalesce(updated_at, created_at, now())
    where admin_seen_at is null;
  end if;
end $$;

create index if not exists orders_admin_unseen_idx
  on orders (created_at desc)
  where admin_seen_at is null;
