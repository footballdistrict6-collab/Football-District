-- =============================================================================
-- 0004 — Checkout on the promotion engine
--
-- Safe to run while the current site is live: it only ADDS columns/functions.
-- The existing process_checkout is not changed; place_order wraps it, so stock
-- and loyalty logic stay exactly as they are.
--
--   orders:       subtotal, discount_total, shipping, shipping_discount, pricing (snapshot)
--   order_items:  product_id, line_id, title, customizations, discount_amount,
--                 line_total, allocations  (per-line discount split, for refunds)
--   promotion_redemptions.phone_key  (per-customer limits for guests)
--
--   place_order(...)              server only (service_role): one transaction that
--                                 locks the promotions being redeemed, re-checks
--                                 active/dates/limits, calls process_checkout, stores
--                                 the pricing details and the redemptions.
--   promotion_usage_counts(...)   server only: uses per promotion (total / this customer)
--   customer_order_count(...)     server only: previous orders (first-order offers)
--   trigger: cancelling/returning an order releases its redemptions (and
--            un-cancelling re-activates them)
-- =============================================================================

begin;

-- ---------------------------------------------------------------- columns
alter table public.orders
  add column if not exists subtotal numeric(10, 2),
  add column if not exists discount_total numeric(10, 2) not null default 0,
  add column if not exists shipping numeric(10, 2),
  add column if not exists shipping_discount numeric(10, 2) not null default 0,
  add column if not exists pricing jsonb;

alter table public.order_items
  add column if not exists product_id uuid,
  add column if not exists line_id text,
  add column if not exists title text,
  add column if not exists customizations jsonb not null default '[]'::jsonb,
  add column if not exists discount_amount numeric(10, 2) not null default 0,
  add column if not exists line_total numeric(10, 2),
  add column if not exists allocations jsonb not null default '[]'::jsonb;

alter table public.promotion_redemptions
  add column if not exists phone_key text;

create index if not exists promotion_redemptions_phone_idx
  on public.promotion_redemptions (promotion_id, phone_key)
  where status = 'active' and phone_key is not null;

-- ---------------------------------------------------------------- helpers
-- Lebanese numbers in any format → national digits: "+961 70 123 456", "0096170123456",
-- "70123456" → "70123456"; "03 123 456" → "3123456".
create or replace function public.normalize_phone(p text)
returns text
language sql
immutable
as $$
  select nullif(
    regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^(00)?961', ''), '^0+', ''),
    ''
  )
$$;

create or replace function public.customer_order_count(p_user_id uuid, p_phone_key text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.orders o
  where coalesce(o.order_status, o.status, '') not in ('Cancelled', 'Returned')
    and (
      (p_user_id is not null and o.user_id = p_user_id)
      or (p_phone_key is not null and public.normalize_phone(o.phone) = p_phone_key)
    )
$$;

create or replace function public.promotion_usage_counts(p_ids uuid[], p_customer_key text, p_phone_key text)
returns table (promotion_id uuid, total integer, customer integer)
language sql
stable
security definer
set search_path = public
as $$
  select r.promotion_id,
         count(*)::int,
         (count(*) filter (
           where (p_customer_key is not null and r.customer_key = p_customer_key)
              or (p_phone_key is not null and r.phone_key = p_phone_key)
         ))::int
  from public.promotion_redemptions r
  where r.status = 'active' and r.promotion_id = any (p_ids)
  group by r.promotion_id
$$;

-- ---------------------------------------------------------------- place_order
create or replace function public.place_order(
  p_customer      jsonb,   -- {first_name, last_name, phone, address, notes, source}
  p_user_id       uuid,    -- verified by the server from the shopper's session; null for guests
  p_customer_key  text,    -- 'user:<uuid>' or 'phone:<digits>'
  p_phone_key     text,
  p_legacy_promo  text,    -- old promo_codes code (passed to process_checkout as before)
  p_promo_code    text,    -- code shown on the order
  p_totals        jsonb,   -- {subtotal, discount, shipping, shipping_discount, total, points}
  p_items         jsonb,   -- [{variant_id, qty, price, product_id, line_id, title, customizations, discount, line_total, allocations}]
  p_redemptions   jsonb,   -- [{promotion_id, amount}]
  p_pricing       jsonb    -- snapshot of the applied promotions, for support/refunds
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r          record;
  p          public.promotions%rowtype;
  v_total    integer;
  v_customer integer;
  v_order    uuid;
  v_item_ids integer[];
  v_n        integer := jsonb_array_length(coalesce(p_items, '[]'::jsonb));
begin
  -- 1. Lock every promotion being redeemed (fixed order → no deadlocks), then re-check.
  --    Concurrent checkouts of the same promotion queue here, so limits can't be overshot.
  for r in
    select distinct (x ->> 'promotion_id')::uuid as id
    from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) x
    order by 1
  loop
    select * into p from public.promotions where id = r.id for update;
    if not found
       or not p.is_active
       or (p.starts_at is not null and p.starts_at > now())
       or (p.ends_at is not null and p.ends_at <= now()) then
      raise exception 'PROMO_UNAVAILABLE:%', r.id using errcode = 'P0001';
    end if;

    select count(*),
           count(*) filter (
             where (p_customer_key is not null and customer_key = p_customer_key)
                or (p_phone_key is not null and phone_key = p_phone_key)
           )
      into v_total, v_customer
    from public.promotion_redemptions
    where promotion_id = r.id and status = 'active';

    if p.usage_limit_total is not null and v_total >= p.usage_limit_total then
      raise exception 'PROMO_LIMIT:%', r.id using errcode = 'P0001';
    end if;
    if p.usage_limit_per_customer is not null and v_customer >= p.usage_limit_per_customer then
      raise exception 'PROMO_CUSTOMER_LIMIT:%', r.id using errcode = 'P0001';
    end if;
  end loop;

  -- 2. Run the existing checkout as the shopper (it reads auth.uid()).
  if p_user_id is not null then
    perform set_config('request.jwt.claim.sub', p_user_id::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  end if;

  v_order := public.process_checkout(
    p_first_name    => p_customer ->> 'first_name',
    p_last_name     => p_customer ->> 'last_name',
    p_phone         => p_customer ->> 'phone',
    p_address       => p_customer ->> 'address',
    p_notes         => nullif(p_customer ->> 'notes', ''),
    p_source        => coalesce(p_customer ->> 'source', 'Website'),
    p_promo         => p_legacy_promo,
    p_total         => (p_totals ->> 'total')::numeric,
    p_points_earned => coalesce((p_totals ->> 'points')::integer, 0),
    p_items         => p_items
  );

  -- 3. Pricing details on the order.
  update public.orders
     set user_id           = coalesce(user_id, p_user_id),
         promo_code        = coalesce(nullif(p_promo_code, ''), promo_code),
         subtotal          = (p_totals ->> 'subtotal')::numeric,
         discount_total    = coalesce((p_totals ->> 'discount')::numeric, 0),
         shipping          = (p_totals ->> 'shipping')::numeric,
         shipping_discount = coalesce((p_totals ->> 'shipping_discount')::numeric, 0),
         pricing           = p_pricing
   where id = v_order;

  -- 4. Per-line discount split. process_checkout inserts one order_items row per
  --    p_items entry in order; match them up (and only if they line up exactly).
  select array_agg(id order by id) into v_item_ids from public.order_items where order_id = v_order;
  if coalesce(array_length(v_item_ids, 1), 0) = v_n then
    for i in 1 .. v_n loop
      update public.order_items oi
         set product_id      = nullif(x ->> 'product_id', '')::uuid,
             line_id         = x ->> 'line_id',
             title           = x ->> 'title',
             customizations  = coalesce(x -> 'customizations', '[]'::jsonb),
             discount_amount = coalesce((x ->> 'discount')::numeric, 0),
             line_total      = (x ->> 'line_total')::numeric,
             allocations     = coalesce(x -> 'allocations', '[]'::jsonb)
        from (select p_items -> (i - 1) as x) s
       where oi.id = v_item_ids[i]
         and oi.variant_id::text is not distinct from (s.x ->> 'variant_id');
    end loop;
  end if;

  -- 5. Redemptions.
  insert into public.promotion_redemptions (promotion_id, order_id, user_id, customer_key, phone_key, discount_amount)
  select (x ->> 'promotion_id')::uuid, v_order, p_user_id, p_customer_key, p_phone_key,
         round(coalesce((x ->> 'amount')::numeric, 0), 2)
  from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) x;

  return v_order;
end
$$;

-- ---------------------------------------------------------------- release on cancel
create or replace function public.orders_sync_redemptions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  was_void boolean := coalesce(old.order_status, old.status, '') in ('Cancelled', 'Returned');
  is_void  boolean := coalesce(new.order_status, new.status, '') in ('Cancelled', 'Returned');
begin
  if is_void and not was_void then
    update public.promotion_redemptions set status = 'released' where order_id = new.id and status = 'active';
  elsif was_void and not is_void then
    update public.promotion_redemptions set status = 'active' where order_id = new.id and status = 'released';
  end if;
  return new;
end
$$;

drop trigger if exists orders_sync_redemptions on public.orders;
create trigger orders_sync_redemptions
  after update of order_status, status on public.orders
  for each row execute function public.orders_sync_redemptions();

-- ---------------------------------------------------------------- permissions
revoke all on function public.place_order(jsonb, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.promotion_usage_counts(uuid[], text, text) from public, anon, authenticated;
revoke all on function public.customer_order_count(uuid, text) from public, anon, authenticated;
revoke all on function public.orders_sync_redemptions() from public, anon, authenticated;
grant execute on function public.place_order(jsonb, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.promotion_usage_counts(uuid[], text, text) to service_role;
grant execute on function public.customer_order_count(uuid, text) to service_role;

commit;
