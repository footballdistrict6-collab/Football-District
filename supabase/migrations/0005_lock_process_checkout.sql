-- =============================================================================
-- 0005 — Only the server can place orders
--
-- RUN THIS ONLY AFTER the step-4 code is deployed (checkout via place_order and the
-- admin WhatsApp order via /api/admin/orders). Before that, the live site still
-- calls process_checkout from the browser and checkout would break.
--
-- Today anyone with the public anon key can call process_checkout directly with
-- any total. After this, only the service role (our API routes) can.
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

commit;
