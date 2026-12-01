-- =============================================================================
-- 0001 — Security lock-down
--
-- Fixes found during the promotions audit:
--   * anyone holding the public anon key could read every order (names, phones,
--     addresses) and every profile, and — depending on the old policies — write
--     to admin tables;
--   * a signed-in customer could edit their own profile row freely (role, points);
--   * the admin dashboard had no access check.
--
-- After this migration:
--   * `public.is_admin()` = the caller's profiles.role is 'admin';
--   * catalog tables are readable by everyone, writable by admins only;
--   * orders / order_items / profiles are readable by their owner and admins;
--   * customers cannot change their own role or raise their own points;
--   * process_checkout runs as SECURITY DEFINER, so placing orders keeps working
--     without giving shoppers direct insert rights on orders.
--
-- BEFORE RUNNING: keep a copy of the current policies (run in the SQL editor):
--   select schemaname, tablename, policyname, cmd, roles, qual, with_check
--   from pg_policies where schemaname = 'public' order by tablename;
--
-- AFTER RUNNING: make your own account an admin (replace the email):
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'YOUR_ADMIN_EMAIL');
-- =============================================================================

begin;

-- ---------------------------------------------------------------- is_admin()
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- ---------------------------------------------------------------- profile guard
-- Customers may create their own profile and edit their name, and may only
-- LOWER their loyalty points (redeeming a reward). Role and point increases are
-- admin-only. Service role / SQL editor (no anon/authenticated JWT) is unrestricted.
create or replace function public.profiles_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'customer';
    new.loyalty_points := 0;
    return new;
  end if;

  if new.id is distinct from old.id then
    raise exception 'Not allowed to change profile id';
  end if;
  if new.role is distinct from old.role then
    raise exception 'Not allowed to change role';
  end if;
  if coalesce(new.loyalty_points, 0) > coalesce(old.loyalty_points, 0) then
    raise exception 'Not allowed to add loyalty points';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
  before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- ---------------------------------------------------------------- drop old policies
-- The old policy set is replaced as a whole so nothing permissive is left behind.
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in (
        'products', 'product_variants', 'clubs', 'leagues', 'store_settings',
        'popup_settings', 'promo_codes', 'stock_movements', 'orders',
        'order_items', 'profiles'
      )
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------- catalog: public read, admin write
do $$
declare
  t text;
begin
  foreach t in array array['products', 'product_variants', 'clubs', 'leagues', 'store_settings', 'popup_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_read', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',
      t || '_admin_write', t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------- promo_codes (legacy)
-- Still readable by the storefront: the current checkout page validates codes in
-- the browser. Read access is removed in the promotions cut-over migration.
alter table public.promo_codes enable row level security;
create policy promo_codes_read on public.promo_codes for select to anon, authenticated using (true);
create policy promo_codes_admin_write on public.promo_codes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- stock_movements: admin only
alter table public.stock_movements enable row level security;
create policy stock_movements_admin on public.stock_movements for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- orders: owner + admin
-- No insert policy: orders are created only by process_checkout (security definer).
alter table public.orders enable row level security;
create policy orders_read_own on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy orders_admin_update on public.orders for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy orders_admin_delete on public.orders for delete to authenticated
  using (public.is_admin());

alter table public.order_items enable row level security;
create policy order_items_read_own on public.order_items for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.orders o where o.id = order_items.order_id and o.user_id = auth.uid())
  );
create policy order_items_admin_write on public.order_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- profiles: owner + admin
alter table public.profiles enable row level security;
create policy profiles_read_own on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_insert_own on public.profiles for insert to authenticated
  with check (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
create policy profiles_admin_delete on public.profiles for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------- process_checkout
-- Run as owner so it can insert orders / items / stock movements under the
-- stricter policies above. auth.uid() still returns the shopper.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'process_checkout'
  loop
    execute format('alter function %s security definer set search_path = public', f);
  end loop;
end $$;

commit;
