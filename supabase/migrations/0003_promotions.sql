-- =============================================================================
-- 0003 — Rule-based promotions
--
-- promotions             one row per promo; rules live in `conditions` / `actions`
--                        (JSONB, validated by lib/promotions/schema.ts — the same Zod
--                        schema the admin builder and the server use).
-- promotion_redemptions  one row per (promotion, order); counts toward usage limits
--                        while status = 'active', 'released' when the order is
--                        cancelled/returned.
-- public_promotions      the storefront's only window into promotions: active,
--                        AUTOMATIC promos (for badges / "complete the kit" hints).
--                        Codes never leave the server.
--
-- Nothing here is used by the live checkout yet; the cut-over happens in a later
-- migration together with the converted legacy promo codes.
-- =============================================================================

begin;

create extension if not exists citext;

create table if not exists public.promotions (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null check (length(trim(name)) > 0),
  description               text,
  badge_text                text,
  is_active                 boolean not null default true,
  priority                  integer not null default 0,
  trigger                   text not null check (trigger in ('code', 'automatic')),
  code                      citext unique,
  starts_at                 timestamptz,
  ends_at                   timestamptz,
  usage_limit_total         integer check (usage_limit_total is null or usage_limit_total > 0),
  usage_limit_per_customer  integer check (usage_limit_per_customer is null or usage_limit_per_customer > 0),
  stackable                 boolean not null default false,
  max_discount_amount       numeric(10, 2) check (max_discount_amount is null or max_discount_amount > 0),
  conditions                jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions) = 'array'),
  actions                   jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) > 0),
  schema_version            integer not null default 1,
  legacy_promo_code_id      bigint,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),

  constraint promotions_code_matches_trigger check (
    (trigger = 'code' and code is not null and length(trim(code::text)) > 0)
    or (trigger = 'automatic' and code is null)
  ),
  constraint promotions_dates_ordered check (starts_at is null or ends_at is null or starts_at < ends_at)
);

create index if not exists promotions_active_idx on public.promotions (is_active, trigger);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists promotions_touch on public.promotions;
create trigger promotions_touch before update on public.promotions
  for each row execute function public.touch_updated_at();

create table if not exists public.promotion_redemptions (
  id               uuid primary key default gen_random_uuid(),
  promotion_id     uuid not null references public.promotions (id) on delete restrict,
  order_id         uuid not null references public.orders (id) on delete cascade,
  user_id          uuid references auth.users (id) on delete set null,
  -- per-customer limit key: the user id when signed in, else the normalised phone
  customer_key     text not null,
  discount_amount  numeric(10, 2) not null check (discount_amount >= 0),
  status           text not null default 'active' check (status in ('active', 'released')),
  created_at       timestamptz not null default now(),
  unique (promotion_id, order_id)
);

create index if not exists promotion_redemptions_promo_idx
  on public.promotion_redemptions (promotion_id) where status = 'active';
create index if not exists promotion_redemptions_customer_idx
  on public.promotion_redemptions (promotion_id, customer_key) where status = 'active';

-- ---------------------------------------------------------------- RLS: admins only
alter table public.promotions enable row level security;
alter table public.promotion_redemptions enable row level security;

drop policy if exists promotions_admin on public.promotions;
create policy promotions_admin on public.promotions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists promotion_redemptions_admin on public.promotion_redemptions;
create policy promotion_redemptions_admin on public.promotion_redemptions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- storefront view
-- Runs with the view owner's rights (bypasses the admin-only RLS above) but only
-- exposes active automatic promos inside their date window, without codes or limits.
create or replace view public.public_promotions as
  select id, name, description, badge_text, priority, stackable, starts_at, ends_at,
         conditions, actions, schema_version
  from public.promotions
  where is_active
    and trigger = 'automatic'
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now());

revoke all on public.public_promotions from public;
grant select on public.public_promotions to anon, authenticated;

-- ---------------------------------------------------------------- usage counts for admin list
create or replace view public.promotion_usage as
  select promotion_id, count(*)::int as uses, coalesce(sum(discount_amount), 0)::numeric(12, 2) as total_discount
  from public.promotion_redemptions
  where status = 'active'
  group by promotion_id;

alter view public.promotion_usage set (security_invoker = true);
revoke all on public.promotion_usage from public, anon;
grant select on public.promotion_usage to authenticated;

commit;
