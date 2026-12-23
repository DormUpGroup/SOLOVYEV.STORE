-- Admin-uploaded brand logos. Static files in public/assets/brands remain the fallback.

create table if not exists brand_logos (
  slug text primary key,
  brand_name text not null,
  logo_url text not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists brand_logos_updated_at on brand_logos;
create trigger brand_logos_updated_at before update on brand_logos
  for each row execute function set_updated_at();

alter table brand_logos enable row level security;

drop policy if exists "Public read brand_logos" on brand_logos;
create policy "Public read brand_logos" on brand_logos
  for select using (true);

revoke insert, update, delete on brand_logos from public;
revoke insert, update, delete on brand_logos from anon;
revoke insert, update, delete on brand_logos from authenticated;
