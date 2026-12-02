/**
 * FROZEN copy of the old lib/promo.ts (removed in step 6), kept only so
 * legacy.test.ts can keep proving the migrated codes behave exactly as before.
 * Do not use in app code.
 */
/**
 * Promo-code discount calculation. Shared by the checkout page (preview) and
 * /api/checkout (authoritative), so the customer always sees what the server charges.
 */

export interface PromoCode {
  code: string;
  discount_type: string;
  discount_value: number | string;
  target_categories?: string[] | null;
  is_active?: boolean | null;
  min_order_amount?: number | string | null;
  max_discount_amount?: number | string | null;
  start_date?: string | null;
  expiration_date?: string | null;
}

export interface PromoLine {
  price: number; // unit price
  quantity: number;
  category?: string | null;
}

export type PromoResult = { ok: true; discount: number } | { ok: false; error: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function calculatePromoDiscount(promo: PromoCode, lines: PromoLine[], now = new Date()): PromoResult {
  if (promo.is_active === false) return { ok: false, error: '❌ Invalid or expired promo code.' };
  if (promo.start_date && new Date(promo.start_date) > now) {
    return { ok: false, error: '⏳ This promo code is not active yet.' };
  }
  if (promo.expiration_date && new Date(promo.expiration_date) < now) {
    return { ok: false, error: '❌ This promo code has expired.' };
  }

  const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const minOrder = Number(promo.min_order_amount) || 0;
  if (minOrder > 0 && subtotal < minOrder) {
    return { ok: false, error: `⚠️ This code requires a minimum order of $${minOrder.toFixed(2)}.` };
  }

  const targets = promo.target_categories || [];
  const unitPrices: number[] = [];
  for (const l of lines) {
    if (targets.length > 0 && !targets.includes(l.category || '')) continue;
    for (let i = 0; i < l.quantity; i++) unitPrices.push(l.price);
  }
  if (unitPrices.length === 0) {
    return { ok: false, error: '⚠️ This promo code is not applicable to the items in your bag.' };
  }

  unitPrices.sort((a, b) => a - b); // cheapest first: "free" items are the cheaper ones
  const eligibleSubtotal = unitPrices.reduce((s, p) => s + p, 0);
  const value = Number(promo.discount_value) || 0;
  const cheapest = (n: number) => unitPrices.slice(0, n).reduce((s, p) => s + p, 0);
  const needs = (n: number): PromoResult | null =>
    unitPrices.length < n ? { ok: false, error: `⚠️ This offer requires at least ${n} eligible items in your bag.` } : null;

  let discount = 0;
  switch (promo.discount_type) {
    case 'percentage':
      discount = eligibleSubtotal * (value / 100);
      break;
    case 'fixed':
      discount = Math.min(eligibleSubtotal, value);
      break;
    case 'b1g1_free':
      if (needs(2)) return needs(2)!;
      discount = cheapest(Math.floor(unitPrices.length / 2));
      break;
    case 'bogo_50':
      if (needs(2)) return needs(2)!;
      discount = cheapest(Math.floor(unitPrices.length / 2)) * 0.5;
      break;
    case 'b1g1_fixed': {
      // Buy 1, get the 2nd for $X: in every pair, the cheaper item costs discount_value.
      if (needs(2)) return needs(2)!;
      const pairs = Math.floor(unitPrices.length / 2);
      for (let i = 0; i < pairs; i++) discount += Math.max(0, unitPrices[i] - value);
      break;
    }
    case 'b2g1_free':
      if (needs(3)) return needs(3)!;
      discount = cheapest(Math.floor(unitPrices.length / 3));
      break;
    default:
      discount = 0;
  }

  const maxDiscount = Number(promo.max_discount_amount) || 0;
  if (maxDiscount > 0) discount = Math.min(discount, maxDiscount);

  discount = round2(discount);
  if (discount <= 0) {
    return { ok: false, error: '⚠️ Code applied, but no discount amount was generated based on your bag contents.' };
  }
  return { ok: true, discount };
}
