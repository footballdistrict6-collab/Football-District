import 'server-only';
/**
 * Server-side pricing: the single place that decides what a bag costs. Used by
 * POST /api/cart/price (what the cart and checkout show) and POST /api/checkout
 * (what the order is placed at). Reads with the service role; nothing about money
 * comes from the browser.
 */
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { CatalogProduct, CatalogVariant } from './catalog';
import {
  SHIPPING_FEE,
  normalizePhone,
  resolveLines,
  toEngineLines,
  type CartLineInput,
  type ResolvedLine,
} from './checkout';
import { applyPromotions, type EngineCustomer, type EnginePromotion, type PromotionResult } from './engine';
import { legacyToPromotion, type LegacyPromoCode } from './legacy';
import { PromotionInputSchema, parsePromotionRow } from './schema';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPromotionUuid = (id: string) => UUID.test(id);

export interface Shopper {
  userId: string | null;
  email: string | null;
  isLoggedIn: boolean;
  ordersCount: number;
  /** 'user:<uuid>' or 'phone:<digits>' (null for an anonymous guest without phone yet). */
  customerKey: string | null;
  phoneKey: string | null;
}

/** Identifies the shopper from their Supabase session token (verified) and the phone they typed. */
export async function resolveShopper(authHeader: string | null, phone?: string | null): Promise<Shopper> {
  const db = supabaseAdmin();
  let userId: string | null = null;
  let email: string | null = null;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) {
    const { data } = await db.auth.getUser(token);
    if (data.user) {
      userId = data.user.id;
      email = data.user.email?.toLowerCase() ?? null;
    }
  }
  const phoneKey = normalizePhone(phone);
  let ordersCount = 0;
  if (userId || phoneKey) {
    const { data, error } = await db.rpc('customer_order_count', { p_user_id: userId, p_phone_key: phoneKey });
    if (!error) ordersCount = Number(data) || 0;
  }
  return {
    userId,
    email,
    isLoggedIn: !!userId,
    ordersCount,
    customerKey: userId ? `user:${userId}` : phoneKey ? `phone:${phoneKey}` : null,
    phoneKey,
  };
}

interface LoadedPromotions {
  promotions: EnginePromotion[];
  /** Set when the entered code exists only in the old promo_codes table (until step 6). */
  legacyCode: string | null;
}

async function loadPromotions(code: string | null, shopper: Shopper): Promise<LoadedPromotions> {
  const db = supabaseAdmin();
  const [auto, byCode] = await Promise.all([
    db.from('promotions').select('*').eq('trigger', 'automatic').eq('is_active', true),
    code ? db.from('promotions').select('*').eq('code', code) : Promise.resolve({ data: [], error: null }),
  ]);
  if (auto.error) throw new Error(`promotions: ${auto.error.message}`);
  if (byCode.error) throw new Error(`promotions: ${byCode.error.message}`);

  const promotions: EnginePromotion[] = [];
  for (const row of [...(auto.data ?? []), ...(byCode.data ?? [])]) {
    const parsed = parsePromotionRow(row);
    if (parsed.ok) promotions.push({ ...parsed.promotion, id: parsed.promotion.id });
    else console.warn(`Promotion ${row.id} skipped: rules do not validate`, parsed.error.issues[0]);
  }

  // Bridge: codes not yet migrated to `promotions` still work from promo_codes.
  let legacyCode: string | null = null;
  if (code && !(byCode.data ?? []).length) {
    const { data: legacy } = await db.from('promo_codes').select('*').eq('code', code).maybeSingle();
    if (legacy) {
      const parsed = PromotionInputSchema.safeParse(legacyToPromotion(legacy as LegacyPromoCode));
      if (parsed.success) {
        promotions.push({ ...parsed.data, id: `legacy:${legacy.id}`, usage: { total: Number(legacy.usage_count) || 0, customer: 0 } });
        legacyCode = String(legacy.code);
      }
    }
  }

  // Usage counts for limits.
  const ids = promotions.map((p) => p.id).filter(isPromotionUuid);
  if (ids.length) {
    const { data, error } = await db.rpc('promotion_usage_counts', {
      p_ids: ids,
      p_customer_key: shopper.customerKey,
      p_phone_key: shopper.phoneKey,
    });
    if (error) throw new Error(`usage: ${error.message}`);
    const byId = new Map((data as { promotion_id: string; total: number; customer: number }[]).map((u) => [u.promotion_id, u]));
    for (const p of promotions) {
      if (!isPromotionUuid(p.id)) continue;
      const u = byId.get(p.id);
      p.usage = { total: u?.total ?? 0, customer: u?.customer ?? 0 };
    }
  }
  return { promotions, legacyCode };
}

export interface PricedCart {
  lines: ResolvedLine[];
  result: PromotionResult;
  promotions: EnginePromotion[];
  legacyCode: string | null;
}

export type PriceOutcome = { ok: true; cart: PricedCart } | { ok: false; error: string; status: number };

export async function priceCart(input: { lines: CartLineInput[]; code: string | null; shopper: Shopper }): Promise<PriceOutcome> {
  const db = supabaseAdmin();
  const productIds = [...new Set(input.lines.map((l) => l.productId))];
  const variantIds = [...new Set(input.lines.map((l) => l.variantId).filter((v) => !v.startsWith('fallback-') && /^\d+$/.test(v)))];
  if (input.lines.some((l) => !l.variantId.startsWith('fallback-') && !/^\d+$/.test(l.variantId))) {
    return { ok: false, error: 'An item in your bag is no longer available. Please review your cart.', status: 409 };
  }

  const [p, v] = await Promise.all([
    db.from('products').select('*').in('id', productIds),
    variantIds.length ? db.from('product_variants').select('*').in('id', variantIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (p.error || v.error) return { ok: false, error: 'Could not check your bag right now. Please try again.', status: 503 };

  const resolved = resolveLines(
    input.lines,
    new Map((p.data as CatalogProduct[]).map((x) => [String(x.id), x])),
    new Map((v.data as CatalogVariant[]).map((x) => [String(x.id), x])),
  );
  if ('error' in resolved) return { ok: false, error: resolved.error, status: 409 };

  let loaded: LoadedPromotions;
  try {
    loaded = await loadPromotions(input.code, input.shopper);
  } catch (e) {
    console.error('Pricing: could not load promotions', e);
    return { ok: false, error: 'Could not check offers right now. Please try again.', status: 503 };
  }

  const customer: EngineCustomer = {
    userId: input.shopper.userId,
    email: input.shopper.email,
    isLoggedIn: input.shopper.isLoggedIn,
    ordersCount: input.shopper.ordersCount,
  };
  const result = applyPromotions(toEngineLines(resolved.lines), customer, loaded.promotions, {
    code: input.code,
    shipping: SHIPPING_FEE,
  });
  return { ok: true, cart: { lines: resolved.lines, result, promotions: loaded.promotions, legacyCode: loaded.legacyCode } };
}

/** "summer26 " → "SUMMER26"; empty → null. */
export const cleanCode = (v: unknown) => {
  const c = typeof v === 'string' ? v.trim().toUpperCase().slice(0, 40) : '';
  return c || null;
};
