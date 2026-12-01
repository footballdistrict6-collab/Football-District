/**
 * Converts a row of the old `promo_codes` table into a promotion. Used by the
 * migration (which generates SQL from this function) and by the equivalence test
 * that checks old and new engines agree.
 *
 * Old codes discounted the printed price (the $5 surcharge was part of the unit
 * price), so converted rules use customization: 'include' to behave identically.
 */
import type { Condition, ItemFilter, PromotionDraft } from './schema';
import { bogo, fixedOff, percentOff } from './presets';

export interface LegacyPromoCode {
  id: number;
  code: string;
  description?: string | null;
  discount_type: string;
  discount_value: number | string;
  target_categories?: string[] | null;
  is_active?: boolean | null;
  min_order_amount?: number | string | null;
  max_discount_amount?: number | string | null;
  start_date?: string | null;
  expiration_date?: string | null;
  usage_limit?: number | null;
  usage_per_customer?: number | null;
}

const posNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : null);

export function legacyToPromotion(row: LegacyPromoCode): PromotionDraft & { legacy_promo_code_id: number } {
  const target: ItemFilter = row.target_categories?.length ? { categories: [...row.target_categories] } : {};
  const value = Number(row.discount_value) || 0;
  const mode = 'include' as const;

  let action: PromotionDraft['actions'][number];
  switch (row.discount_type) {
    case 'percentage':
      action = percentOff(Math.min(100, Math.max(0.01, value)), target, mode);
      break;
    case 'fixed':
      action = fixedOff(Math.max(0.01, value), target, mode);
      break;
    case 'b1g1_free':
      action = bogo(1, 1, { type: 'free' }, target, mode);
      break;
    case 'bogo_50':
      action = bogo(1, 1, { type: 'percent_off', percent: 50 }, target, mode);
      break;
    case 'b2g1_free':
      action = bogo(2, 1, { type: 'free' }, target, mode);
      break;
    case 'b1g1_fixed':
      action = bogo(1, 1, { type: 'fixed_price', price: Math.max(0, value) }, target, mode);
      break;
    default:
      throw new Error(`Unknown legacy discount_type "${row.discount_type}" on code ${row.code}`);
  }

  const conditions: Condition[] = [];
  const minOrder = posNum(row.min_order_amount);
  if (minOrder) conditions.push({ type: 'cart_subtotal', min: minOrder });

  const startsAt = iso(row.start_date);
  let endsAt = iso(row.expiration_date);
  if (startsAt && endsAt && new Date(startsAt) >= new Date(endsAt)) endsAt = new Date(new Date(startsAt).getTime() + 1000).toISOString();

  return {
    name: row.code,
    description: row.description || null,
    trigger: 'code',
    code: row.code.trim().toUpperCase(),
    is_active: row.is_active !== false,
    priority: 0,
    stackable: false,
    starts_at: startsAt,
    ends_at: endsAt,
    usage_limit_total: posNum(row.usage_limit),
    usage_limit_per_customer: posNum(row.usage_per_customer),
    max_discount_amount: posNum(row.max_discount_amount),
    conditions,
    actions: [action],
    legacy_promo_code_id: row.id,
  };
}
