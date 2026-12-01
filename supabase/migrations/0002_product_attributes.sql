-- =============================================================================
-- 0002 — Product attributes for promotion targeting
--
-- Everything is nullable / defaulted: existing pages keep working while the data
-- is filled in (admin bulk tagger, step 3).
--
--   products.brand             'Nike', 'Adidas', 'Puma', …
--   products.club_id           already existed (FK → clubs); now populated via admin
--   products.kit_type          home | away | third | goalkeeper | training | other
--   products.gender            men | women | unisex
--   products.age_group         adult | kids
--   products.sport             default 'football'
--   products.collections       e.g. {'World Cup 2026'}
--   products.tags              free-form, e.g. {'new-season','clearance'}
--   products.compare_at_price  "was" price; on sale when compare_at_price > price
--   product_variants.color
--   product_variants.price_override   per-size price; null = product price
-- =============================================================================

begin;

alter table public.products
  add column if not exists brand text,
  add column if not exists kit_type text,
  add column if not exists gender text,
  add column if not exists age_group text,
  add column if not exists sport text not null default 'football',
  add column if not exists collections text[] not null default '{}',
  add column if not exists tags text[] not null default '{}',
  add column if not exists compare_at_price numeric(10, 2);

alter table public.products drop constraint if exists products_kit_type_check;
alter table public.products add constraint products_kit_type_check
  check (kit_type is null or kit_type in ('home', 'away', 'third', 'goalkeeper', 'training', 'other'));

alter table public.products drop constraint if exists products_gender_check;
alter table public.products add constraint products_gender_check
  check (gender is null or gender in ('men', 'women', 'unisex'));

alter table public.products drop constraint if exists products_age_group_check;
alter table public.products add constraint products_age_group_check
  check (age_group is null or age_group in ('adult', 'kids'));

alter table public.product_variants
  add column if not exists color text,
  add column if not exists price_override numeric(10, 2);

alter table public.product_variants drop constraint if exists product_variants_price_override_check;
alter table public.product_variants add constraint product_variants_price_override_check
  check (price_override is null or price_override >= 0);

create index if not exists products_club_id_idx on public.products (club_id);
create index if not exists products_tags_idx on public.products using gin (tags);
create index if not exists products_collections_idx on public.products using gin (collections);

-- ---------------------------------------------------------------- clean league values
update public.products set league = 'Premier League' where league = 'Premier league';
update public.products set league = 'Other / National' where league = 'National';

-- leagues table mirrors the values products use, so pickers have a list
insert into public.leagues (name)
select distinct p.league from public.products p
where p.league is not null
  and not exists (select 1 from public.leagues l where l.name = p.league);

-- ---------------------------------------------------------------- safe backfills
update public.products set age_group = 'kids'
where age_group is null and category in ('Kids', 'Kids Set');

update public.products set age_group = 'adult'
where age_group is null;

update public.products set kit_type = case
    when title ~* '\m(goalkeeper|gk)\M' then 'goalkeeper'
    when title ~* '\mthird\M' then 'third'
    when title ~* '\maway\M' then 'away'
    when title ~* '\mhome\M' then 'home'
    when title ~* '\mtraining\M' then 'training'
  end
where kit_type is null
  and category in ('Kits', 'Retro Kits', 'Kids', 'Kids Set', 'Full Sets', 'Special Orders', 'Long Sleeves')
  and title ~* '\m(goalkeeper|gk|third|away|home|training)\M';

commit;
