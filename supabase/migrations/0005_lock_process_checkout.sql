-- =============================================================================
-- 0005 — Only the server can place orders; old promo codes are archived
--
-- RUN THIS ONLY AFTER the new code is deployed (checkout via place_order, the
-- admin WhatsApp order via /api/admin/orders, codes read from promotions). Before
-- that, the live site still calls process_checkout and reads promo_codes from the
-- browser, and checkout would break.
--
-- 1. Today anyone with the public anon key can call process_checkout directly with
--    any total. After this, only the service role (our API routes) can.
-- 2. promo_codes is kept as an archive (migration 0006 copied it into promotions),
--    but nobody except admins can read it any more — today anyone can list every
--    code. The table is not renamed or dropped, in case process_checkout uses it.
-- =============================================================================

begin;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'process_checkout'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$$;

drop policy if exists promo_codes_read on public.promo_codes;
drop policy if exists promo_codes_admin_read on public.promo_codes;
create policy promo_codes_admin_read on public.promo_codes for select to authenticated using (public.is_admin());

comment on table public.promo_codes is
  'ARCHIVE — replaced by promotions (copied by migration 0006, see promotions.legacy_promo_code_id). Not used by the store.';

commit;
