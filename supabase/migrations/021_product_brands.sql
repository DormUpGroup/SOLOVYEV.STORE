-- Any product can belong to several brands. `brand` stays the first/primary name.

alter table products
  add column if not exists brands text[] not null default '{}';

update products
set brands = array[btrim(brand)]
where brand is not null
  and btrim(brand) <> ''
  and (brands is null or cardinality(brands) = 0);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'brand_secondary'
  ) then
    update products
    set brands = brands || array[btrim(brand_secondary)]
    where brand_secondary is not null
      and btrim(brand_secondary) <> ''
      and not exists (
        select 1
        from unnest(brands) as existing(name)
        where lower(btrim(existing.name)) = lower(btrim(brand_secondary))
      );
  end if;
end $$;

-- One-time fill for current collabs. Storefront logic does not depend on these titles.
update products
set brands = brands || array['Off-White']
where title = 'Nike & Off White rubber dunk yellow'
  and brand = 'Nike'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'off-white'
  );

update products
set brands = brands || array['Adidas']
where title = 'Bape & Adidas black red zip hoodie'
  and brand = 'Bape'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'adidas'
  );

update products
set brands = brands || array['Supreme']
where title = 'Jordan 23 & Supreme sneakers'
  and brand = 'Jordan'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'supreme'
  );

update products
set brands = brands || array['Uniqlo']
where title = 'JW Anderson &uniqlo jeans'
  and brand = 'JW Anderson'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'uniqlo'
  );

update products
set brands = brands || array['Marcelo Miracles']
where title = 'Jil Sander & Marcelo Miracles double t-shirt black'
  and brand = 'Jil Sander'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'marcelo miracles'
  );

update products
set brands = brands || array['Wales Bonner']
where title = 'Adidas Wales Bonner brown sneakers'
  and brand = 'Adidas'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'wales bonner'
  );

update products
set brands = brands || array['Y-3']
where title = 'Adidas Yohji Yamamoto Y3 shoes'
  and brand = 'Adidas'
  and not exists (
    select 1 from unnest(brands) as existing(name)
    where lower(btrim(existing.name)) = 'y-3'
  );

update products
set brand = brands[1]
where cardinality(brands) > 0
  and brand is distinct from brands[1];
