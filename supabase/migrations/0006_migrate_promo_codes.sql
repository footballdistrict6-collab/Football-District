-- =============================================================================
-- 0006 — Copy the old promo codes into promotions
--
-- Generated 2026-12-02 by scripts/legacy-promotions-sql.ts from the live
-- promo_codes rows. Same rules as before (checked by lib/promotions/__tests__/legacy.test.ts):
-- old codes discounted printing too, so they use "printing included".
-- Safe to run more than once: codes that already exist in promotions are skipped.
-- Run BEFORE deploying step 6 (the checkout stops reading promo_codes).
-- =============================================================================

begin;

-- 35: percentage 35 on Boots
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select '35', null, null, true, 0, 'code', '35', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Boots"]},"percent":35,"customization":"include"}]'::jsonb, 1, 3
where not exists (select 1 from public.promotions where legacy_promo_code_id = 3 or code = '35');

-- WEEK1: bogo_50 0 on Kits, Retro Kits, Special Orders, Kids, Equipment, Mystery Drop, Boots (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'WEEK1', 'BUY1 GET 2ND 50% OFF', null, false, 0, 'code', 'WEEK1', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Kits","Retro Kits","Special Orders","Kids","Equipment","Mystery Drop","Boots"]},"quantity":1},"get":{"filter":{"categories":["Kits","Retro Kits","Special Orders","Kids","Equipment","Mystery Drop","Boots"]},"quantity":1},"reward":{"type":"percent_off","percent":50},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 5
where not exists (select 1 from public.promotions where legacy_promo_code_id = 5 or code = 'WEEK1');

-- SOCKS: b2g1_free 0 on Equipment
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'SOCKS', 'BUY2GET1', null, true, 0, 'code', 'SOCKS', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Equipment"]},"quantity":2},"get":{"filter":{"categories":["Equipment"]},"quantity":1},"reward":{"type":"free"},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 6
where not exists (select 1 from public.promotions where legacy_promo_code_id = 6 or code = 'SOCKS');

-- JEMLELEADER: percentage 54 on Kits, Retro Kits, Kids, Winter Collection, Full Sets, Puffer Jackets, Sweatshirts, Tracksuits, Long Sleeves, Windbreakers, Mystery Drop, Pre-Order, Boots, Special Orders, Equipment
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'JEMLELEADER', null, null, true, 0, 'code', 'JEMLELEADER', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits","Kids","Winter Collection","Full Sets","Puffer Jackets","Sweatshirts","Tracksuits","Long Sleeves","Windbreakers","Mystery Drop","Pre-Order","Boots","Special Orders","Equipment"]},"percent":54,"customization":"include"}]'::jsonb, 1, 8
where not exists (select 1 from public.promotions where legacy_promo_code_id = 8 or code = 'JEMLELEADER');

-- BUY1: b1g1_free 0 on Kits, Retro Kits (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'BUY1', 'USE IT TO CLAIM BUY 1 GET 1 On all Kits', null, false, 0, 'code', 'BUY1', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"get":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"reward":{"type":"free"},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 10
where not exists (select 1 from public.promotions where legacy_promo_code_id = 10 or code = 'BUY1');

-- 50%: percentage 50 on Kits, Retro Kits (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select '50%', 'Use TO CLAIM 50% OFF ON ALL JERSEYS', null, false, 0, 'code', '50%', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits"]},"percent":50,"customization":"include"}]'::jsonb, 1, 11
where not exists (select 1 from public.promotions where legacy_promo_code_id = 11 or code = '50%');

-- 30%: percentage 30 on Kits, Retro Kits, Kids
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select '30%', '30% OFF ON ALL JERSEYS', null, true, 0, 'code', '30%', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits","Kids"]},"percent":30,"customization":"include"}]'::jsonb, 1, 18
where not exists (select 1 from public.promotions where legacy_promo_code_id = 18 or code = '30%');

-- JEMLE: percentage 33 on Winter Collection, Full Sets, Tracksuits, Windbreakers
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'JEMLE', null, null, true, 0, 'code', 'JEMLE', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Winter Collection","Full Sets","Tracksuits","Windbreakers"]},"percent":33,"customization":"include"}]'::jsonb, 1, 19
where not exists (select 1 from public.promotions where legacy_promo_code_id = 19 or code = 'JEMLE');

-- PAY2: b2g1_free 0 on Kits, Retro Kits, Kids, Full Sets, Mystery Drop, Boots (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'PAY2', 'BUY 2 GET 1 FREE', null, false, 0, 'code', 'PAY2', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Kits","Retro Kits","Kids","Full Sets","Mystery Drop","Boots"]},"quantity":2},"get":{"filter":{"categories":["Kits","Retro Kits","Kids","Full Sets","Mystery Drop","Boots"]},"quantity":1},"reward":{"type":"free"},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 22
where not exists (select 1 from public.promotions where legacy_promo_code_id = 22 or code = 'PAY2');

-- PL: percentage 30 on Kits, Retro Kits (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'PL', 'Premier League OFFER', null, false, 0, 'code', 'PL', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits"]},"percent":30,"customization":"include"}]'::jsonb, 1, 23
where not exists (select 1 from public.promotions where legacy_promo_code_id = 23 or code = 'PL');

-- BLACKFRIDAY: percentage 30 on Kits, Retro Kits, Kids (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'BLACKFRIDAY', '17.5$ JERSEY INSTEAF OF 25$ black friday', null, false, 0, 'code', 'BLACKFRIDAY', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits","Kids"]},"percent":30,"customization":"include"}]'::jsonb, 1, 24
where not exists (select 1 from public.promotions where legacy_promo_code_id = 24 or code = 'BLACKFRIDAY');

-- STOCK: percentage 30 on Kits, Retro Kits (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'STOCK', 'Jersey for 17.5$', null, false, 0, 'code', 'STOCK', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"percentage_off","target":{"categories":["Kits","Retro Kits"]},"percent":30,"customization":"include"}]'::jsonb, 1, 25
where not exists (select 1 from public.promotions where legacy_promo_code_id = 25 or code = 'STOCK');

-- JERSEYS: b1g1_fixed 9.99 on Kits, Retro Kits (inactive)
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'JERSEYS', 'BUY 1 GET 2ND FOR 9.99$ ONLY', null, false, 0, 'code', 'JERSEYS', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"get":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"reward":{"type":"fixed_price","price":9.99},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 26
where not exists (select 1 from public.promotions where legacy_promo_code_id = 26 or code = 'JERSEYS');

-- PAY1: b1g1_free 0 on Kits, Retro Kits
insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,
  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)
select 'PAY1', 'BUY1 GET1 BUY2 GET3 BUY3 GET 5', null, true, 0, 'code', 'PAY1', null, null, null, null, false, null, '[]'::jsonb, '[{"type":"buy_x_get_y","buy":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"get":{"filter":{"categories":["Kits","Retro Kits"]},"quantity":1},"reward":{"type":"free"},"select":"cheapest","repeat":true,"customization":"include"}]'::jsonb, 1, 27
where not exists (select 1 from public.promotions where legacy_promo_code_id = 27 or code = 'PAY1');

commit;
