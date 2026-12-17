-- Run against a local Supabase with the migrations applied. Fixtures roll back.
begin;

insert into auth.users (id, email)
values ('5cf89eb2-76af-4f4a-ac4f-91db13b77377', 'publication-smoke@example.invalid');
select set_config('request.jwt.claim.sub', '5cf89eb2-76af-4f4a-ac4f-91db13b77377', true);

insert into products (id, slug, title, category, price, brand, status, publish_at)
values
  (-101, 'publication-smoke-now', 'Visible today', 'sneakers', 100, 'Test', 'available', null),
  (-102, 'publication-smoke-draft', 'Hidden draft', 'sneakers', 100, 'Test', 'draft', null),
  (-103, 'publication-smoke-drop', 'Future drop', 'sneakers', 100, 'Test', 'new_drop', now() + interval '2 hours'),
  (-104, 'publication-smoke-due', 'Due now', 'sneakers', 100, 'Test', 'available', now());

insert into product_images (product_id, image_url)
values (-101, '/smoke-now.webp'), (-102, '/smoke-draft.webp'),
       (-103, '/smoke-later.webp'), (-104, '/smoke-due.webp');

set local role anon;
do $$
begin
  if (select array_agg(id order by id) from products where id between -104 and -101)
    is distinct from array[-104, -101]::bigint[] then
    raise exception 'Unexpected product visibility';
  end if;
  if (select array_agg(product_id order by product_id) from product_images where product_id between -104 and -101)
    is distinct from array[-104, -101]::bigint[] then
    raise exception 'Unexpected image visibility';
  end if;
  if has_function_privilege('public.set_product_publication(bigint[],timestamptz,text)', 'EXECUTE') then
    raise exception 'Anonymous users can change publication';
  end if;
end;
$$;
reset role;

set local role authenticated;
do $$
begin
  if has_function_privilege('public.set_product_publication(bigint[],timestamptz,text)', 'EXECUTE') then
    raise exception 'Customers can change publication';
  end if;
  begin
    perform create_checkout_order('[{"product_id":-103,"quantity":1}]', 'ILS', '₪');
    raise exception 'Checkout accepted a scheduled product';
  exception when raise_exception then
    if sqlerrm <> 'Cart contains unavailable products' then raise; end if;
  end;
  perform create_checkout_order('[{"product_id":-104,"quantity":1}]', 'ILS', '₪');
end;
$$;
reset role;

set local role service_role;
do $$
declare
  v_result jsonb;
begin
  v_result := set_product_publication(array[-101, -102], now() + interval '1 hour', 'made_to_order');
  if jsonb_array_length(v_result) <> 2
    or (select status from products where id = -101) <> 'available'
    or (select status from products where id = -102) <> 'made_to_order'
    or (select count(*) from products where id in (-101, -102) and publish_at = now() + interval '1 hour') <> 2
    or (select publish_at from products where id = -103) <> now() + interval '2 hours' then
    raise exception 'Bulk scheduling did not set the selected times and preserve statuses';
  end if;

  begin
    perform set_product_publication(array[-101, -9999], null, 'available');
    raise exception 'Bulk publication accepted a missing product';
  exception when no_data_found then
    if (select publish_at from products where id = -101) is distinct from now() + interval '1 hour' then
      raise exception 'Failed batch partially updated products';
    end if;
  end;

  perform set_product_publication(array[-103], null, 'available');
  if (select publish_at from products where id = -103) is not null
    or (select status from products where id = -103) <> 'new_drop' then
    raise exception 'Publish now did not clear the schedule and preserve status';
  end if;
end;
$$;
reset role;

rollback;
