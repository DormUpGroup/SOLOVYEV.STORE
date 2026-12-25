-- Guest checkout. A guest order has no user_id: the buyer is identified by the
-- name and phone on the order. Guests never get the first-order account discount.

alter table orders alter column user_id drop not null;

alter table orders add column if not exists customer_name text;

create or replace function public.create_guest_checkout_order(
  p_items jsonb,
  p_currency_code text,
  p_currency_symbol text,
  p_shipping_method text,
  p_customer_name text,
  p_customer_phone text
)
returns table(
  order_id uuid,
  order_ref text,
  subtotal numeric,
  discount_percent numeric,
  discount_amount numeric,
  shipping_amount numeric,
  shipping_method text
)
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid := gen_random_uuid();
  v_order_ref text := 'SS-' || upper(substr(replace(v_order_id::text, '-', ''), 1, 10));
  v_gross numeric;
  v_item_count int;
  v_shipping_method text := coalesce(nullif(trim(p_shipping_method), ''), 'pickup');
  v_customer_name text := nullif(trim(p_customer_name), '');
  v_customer_phone text := nullif(trim(p_customer_phone), '');
  v_global numeric := 0;
begin
  if v_customer_name is null or v_customer_phone is null then
    raise exception 'Guest name and phone required';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Invalid cart';
  end if;
  if v_shipping_method not in ('pickup', 'locker', 'courier') then
    raise exception 'Invalid shipping method';
  end if;

  select least(100, greatest(0, round(coalesce(
    case
      when coalesce(data->>'globalDiscountPercent', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then (data->>'globalDiscountPercent')::numeric
      else 0
    end
  , 0), 0)))
  into v_global
  from store_config
  where id = 1;
  v_global := coalesce(v_global, 0);

  select count(*), coalesce(sum(
    stacked_unit_price(
      p.price,
      p.original_price,
      case when p.store_discount then v_global else 0 end
    ) * i.quantity
  ), 0)
    into v_item_count, v_gross
  from jsonb_to_recordset(p_items) as i(product_id bigint, size text, quantity int)
  join products p on p.id = i.product_id
  where i.quantity between 1 and 99
    and p.status not in ('sold', 'reserved', 'draft')
    and (p.publish_at is null or p.publish_at <= now());
  if v_item_count <> jsonb_array_length(p_items) or v_gross is null then
    raise exception 'Cart contains unavailable products';
  end if;

  insert into orders (
    id, user_id, order_ref, status, currency_code, currency_symbol, subtotal,
    discount_percent, discount_amount, shipping_method, shipping_amount,
    customer_name, customer_phone
  )
  values (
    v_order_id, null, v_order_ref, 'pending_payment', p_currency_code, p_currency_symbol,
    v_gross, 0, 0, v_shipping_method, 0,
    v_customer_name, v_customer_phone
  );
  insert into order_items (order_id, product_id, product_title, product_slug, product_image, size, quantity, unit_price)
  select
    v_order_id, p.id, p.title, p.slug, p.img, coalesce(i.size, ''), i.quantity,
    stacked_unit_price(
      p.price,
      p.original_price,
      case when p.store_discount then v_global else 0 end
    )
  from jsonb_to_recordset(p_items) as i(product_id bigint, size text, quantity int)
  join products p on p.id = i.product_id
  where p.status not in ('sold', 'reserved', 'draft')
    and (p.publish_at is null or p.publish_at <= now());
  get diagnostics v_item_count = row_count;
  if v_item_count <> jsonb_array_length(p_items) then
    raise exception 'Cart contains unavailable products';
  end if;

  return query select v_order_id, v_order_ref, v_gross, 0::numeric, 0::numeric,
    0::numeric, v_shipping_method;
end;
$$;

revoke all on function public.create_guest_checkout_order(jsonb, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_guest_checkout_order(jsonb, text, text, text, text, text)
  to service_role;
