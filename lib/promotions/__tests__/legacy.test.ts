/**
 * Equivalence: every legacy promo code (the real rows from promo_codes) gives the
 * same discount in the new engine as in the old calculatePromoDiscount, across
 * many random carts. This is the safety net for the migration.
 */
import { describe, expect, it } from 'vitest';
import { calculatePromoDiscount, type PromoCode } from './fixtures/oldPromoEngine';
import { applyPromotions } from '../engine';
import { legacyToPromotion, type LegacyPromoCode } from '../legacy';
import { PromotionInputSchema } from '../schema';
import { guest, line } from './helpers';

// Snapshot of production promo_codes (2026-12-01), plus synthetic rows covering
// the remaining types and fields.
const ROWS: LegacyPromoCode[] = [
  { id: 1, code: 'PL', discount_type: 'percentage', discount_value: 30, target_categories: ['Kits', 'Retro Kits'], is_active: true },
  { id: 2, code: 'PAY2', discount_type: 'b2g1_free', discount_value: 0, target_categories: ['Kits', 'Retro Kits', 'Kids', 'Full Sets', 'Mystery Drop', 'Boots'], is_active: true },
  { id: 3, code: 'SOCKS', discount_type: 'b2g1_free', discount_value: 0, target_categories: ['Equipment'], is_active: true },
  { id: 4, code: 'JEMLELEADER', discount_type: 'percentage', discount_value: 54, target_categories: ['Kits', 'Retro Kits', 'Kids', 'Winter Collection', 'Full Sets', 'Puffer Jackets', 'Sweatshirts', 'Tracksuits', 'Long Sleeves', 'Windbreakers', 'Mystery Drop', 'Pre-Order', 'Boots', 'Special Orders', 'Equipment'], is_active: true },
  { id: 5, code: 'WEEK1', discount_type: 'bogo_50', discount_value: 0, target_categories: ['Kits', 'Retro Kits', 'Special Orders', 'Kids', 'Equipment', 'Mystery Drop', 'Boots'], is_active: true },
  { id: 6, code: '35', discount_type: 'percentage', discount_value: 35, target_categories: ['Boots'], is_active: true },
  { id: 7, code: 'JERSEYS', discount_type: 'b1g1_fixed', discount_value: 9.99, target_categories: ['Kits', 'Retro Kits'], is_active: true },
  { id: 8, code: '50%', discount_type: 'percentage', discount_value: 50, target_categories: ['Kits', 'Retro Kits'], is_active: true },
  { id: 9, code: 'BUY1', discount_type: 'b1g1_free', discount_value: 0, target_categories: ['Kits', 'Retro Kits'], is_active: true },
  { id: 10, code: 'JEMLE', discount_type: 'percentage', discount_value: 33, target_categories: ['Winter Collection', 'Full Sets', 'Tracksuits', 'Windbreakers'], is_active: true },
  { id: 11, code: '30%', discount_type: 'percentage', discount_value: 30, target_categories: ['Kits', 'Retro Kits', 'Kids'], is_active: true },
  // synthetic
  { id: 100, code: 'FIX15', discount_type: 'fixed', discount_value: 15, target_categories: [], min_order_amount: 40, is_active: true },
  { id: 101, code: 'CAP', discount_type: 'percentage', discount_value: 40, target_categories: null, max_discount_amount: 12.5, is_active: true },
  { id: 102, code: 'HALFKIDS', discount_type: 'bogo_50', discount_value: 0, target_categories: ['Kids'], min_order_amount: 30, max_discount_amount: 20, is_active: true },
  { id: 103, code: 'B1G1FX', discount_type: 'b1g1_fixed', discount_value: 30, target_categories: ['Boots'], is_active: true },
];

const CATEGORIES = ['Kits', 'Retro Kits', 'Kids', 'Equipment', 'Boots', 'Tracksuits', 'Windbreakers', 'Full Sets'];
const PRICES = [9.99, 14.99, 19.99, 24.99, 29.99, 34.99, 45, 59.99, 89.99, 120];

let s = 7;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

describe('legacy promo codes', () => {
  it('every row converts to a valid promotion', () => {
    for (const row of ROWS) {
      const draft = legacyToPromotion(row);
      expect(() => PromotionInputSchema.parse(draft), row.code).not.toThrow();
    }
  });

  it('new engine matches the old calculation on 400 random carts per code', () => {
    let compared = 0;
    let halfCentTies = 0;
    for (const row of ROWS) {
      const promotion = { ...PromotionInputSchema.parse(legacyToPromotion(row)), id: `legacy-${row.id}` };
      for (let n = 0; n < 400; n++) {
        const cart = Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, i) => {
          const printed = rnd() < 0.3;
          return { category: pick(CATEGORIES), price: pick(PRICES), qty: 1 + Math.floor(rnd() * 3), printed, i };
        });

        // old engine: printing was folded into the unit price (+$5)
        const old = calculatePromoDiscount(
          row as PromoCode,
          cart.map((c) => ({ price: Math.round((c.price + (c.printed ? 5 : 0)) * 100) / 100, quantity: c.qty, category: c.category })),
        );
        const now = applyPromotions(
          cart.map((c) => line({ id: `c${c.i}`, price: c.price, qty: c.qty, category: c.category, print: c.printed ? 5 : undefined })),
          guest,
          [promotion],
          { code: row.code },
        );

        const oldDiscount = old.ok ? old.discount : 0;
        const diffCents = Math.round((now.cartDiscount - oldDiscount) * 100);
        if (diffCents !== 0) {
          // Only allowed difference: the old float math rounded exact half-cent
          // percentages down (43.485 → 43.48); the cent-based engine rounds them up.
          const targets = row.target_categories ?? [];
          const unitCents = cart
            .filter((c) => targets.length === 0 || targets.includes(c.category))
            .flatMap((c) => Array(c.qty).fill(Math.round((c.price + (c.printed ? 5 : 0)) * 100)) as number[])
            .sort((a, b) => a - b);
          const exact =
            row.discount_type === 'percentage'
              ? (unitCents.reduce((a, b) => a + b, 0) * Number(row.discount_value)) / 100
              : row.discount_type === 'bogo_50'
                ? unitCents.slice(0, Math.floor(unitCents.length / 2)).reduce((a, b) => a + b, 0) * 0.5
                : 0;
          const isHalfCentTie = Math.abs((exact % 1) - 0.5) < 1e-9;
          expect(isHalfCentTie && diffCents === 1, `${row.code} on ${JSON.stringify(cart)}: new ${now.cartDiscount} vs old ${oldDiscount}`).toBe(true);
          halfCentTies++;
        }
        expect(now.code?.ok, `${row.code} ok-flag on ${JSON.stringify(cart)}`).toBe(old.ok);
        compared++;
      }
    }
    expect(compared).toBe(ROWS.length * 400);
    expect(halfCentTies / compared).toBeLessThan(0.02);
  });

  it('carries over dates, limits and the active flag', () => {
    const p = legacyToPromotion({
      id: 9,
      code: 'old',
      discount_type: 'percentage',
      discount_value: 10,
      is_active: false,
      start_date: '2026-01-01T00:00:00+00:00',
      expiration_date: '2026-02-01T00:00:00+00:00',
      usage_limit: 50,
      usage_per_customer: 1,
    });
    expect(p).toMatchObject({
      code: 'OLD',
      is_active: false,
      starts_at: '2026-01-01T00:00:00.000Z',
      ends_at: '2026-02-01T00:00:00.000Z',
      usage_limit_total: 50,
      usage_limit_per_customer: 1,
      legacy_promo_code_id: 9,
    });
  });
});
