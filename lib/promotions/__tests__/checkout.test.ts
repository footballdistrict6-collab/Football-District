import { describe, expect, it } from 'vitest';
import { applyPromotions } from '../engine';
import { normalizePhone, parseCartLines, resolveLines, toEngineLines, toPricingView } from '../checkout';
import { legacyToPromotion } from '../legacy';
import { PromotionInputSchema } from '../schema';
import { guest, promo } from './helpers';

const products = new Map([
  ['p-kit', { id: 'p-kit', title: 'Real Madrid Home 26/27', price: 34.99, category: 'Kits', club_id: 'rm', tags: [], in_stock: true, loyalty_points_earned: 30 }],
  ['p-socks', { id: 'p-socks', title: 'RM Socks', price: '9.99', category: 'Equipment', club_id: 'rm', tags: ['socks'], in_stock: true }],
  ['p-gone', { id: 'p-gone', title: 'Old', price: 10, category: 'Kits', in_stock: false }],
]);
const variants = new Map([
  ['11', { id: 11, product_id: 'p-kit', size: 'M' }],
  ['12', { id: 12, product_id: 'p-socks', size: 'One size' }],
]);

const bag = (lines: object[]) => {
  const parsed = parseCartLines(lines);
  if ('error' in parsed) throw new Error(parsed.error);
  const r = resolveLines(parsed.lines, products, variants);
  if ('error' in r) throw new Error(r.error);
  return r.lines;
};

describe('checkout helpers', () => {
  it('rejects empty or stale bags', () => {
    expect(parseCartLines([])).toEqual({ error: 'Your bag is empty' });
    expect('error' in parseCartLines([{ lineId: 'x', productId: 'p-kit' }])).toBe(true);
    const parsed = parseCartLines([{ lineId: 'a', productId: 'p-gone', variantId: 'fallback-1', quantity: 1 }]);
    if ('error' in parsed) throw new Error();
    expect(resolveLines(parsed.lines, products, variants)).toEqual({ error: 'Out of stock: Old' });
    const wrong = parseCartLines([{ lineId: 'a', productId: 'p-kit', variantId: '12', quantity: 1 }]);
    if ('error' in wrong) throw new Error();
    expect('error' in resolveLines(wrong.lines, products, variants)).toBe(true);
  });

  it('prices printing as a separate part, unit price = item + print (what the bag shows)', () => {
    const lines = bag([{ lineId: 'p-kit-M-PRINT-VINI-7', productId: 'p-kit', variantId: 11, quantity: 2 }]);
    expect(lines[0]).toMatchObject({ basePrice: 34.99, printPrice: 5, unitPrice: 39.99, printText: 'VINI-7', points: 60 });
    const [e] = toEngineLines(lines);
    expect(e.attrs.unitPrice).toBe(34.99);
    expect(e.customizations).toEqual([{ kind: 'name_number', price: 5, label: 'VINI-7' }]);
  });

  it('builds the storefront view: per-line discounts sum to the total discount', () => {
    const lines = bag([
      { lineId: 'k', productId: 'p-kit', variantId: 11, quantity: 1 },
      { lineId: 's', productId: 'p-socks', variantId: '12', quantity: 2 },
    ]);
    const p = promo({ name: 'Socks free with jersey', actions: [{ type: 'buy_x_get_y', buy: { filter: { categories: ['Kits'] }, quantity: 1 }, get: { filter: { tags: ['socks'] }, quantity: 1 }, reward: { type: 'free' } }] }, 'auto-1');
    const r = applyPromotions(toEngineLines(lines), guest, [p], { shipping: 4 });
    const view = toPricingView(lines, r);
    expect(view.discount).toBe(9.99);
    expect(view.lines.find((l) => l.lineId === 's')).toMatchObject({ subtotal: 19.98, discount: 9.99, total: 9.99, promotions: ['Socks free with jersey'] });
    expect(view.lines.reduce((s, l) => s + l.discount, 0)).toBeCloseTo(view.discount, 10);
    expect(view.total).toBe(Math.round((34.99 + 19.98 - 9.99 + 4) * 100) / 100);
  });

  it('legacy bridge: an old code priced through the converter equals the old checkout', () => {
    const lines = bag([{ lineId: 'p-kit-M-PRINT-X-1', productId: 'p-kit', variantId: 11, quantity: 1 }]);
    const legacy = { ...PromotionInputSchema.parse(legacyToPromotion({ id: 1, code: 'PL', discount_type: 'percentage', discount_value: 30, target_categories: ['Kits'], is_active: true })), id: 'legacy:1' };
    const r = applyPromotions(toEngineLines(lines), guest, [legacy], { code: 'pl', shipping: 4 });
    expect(r.code?.ok).toBe(true);
    expect(r.cartDiscount).toBe(12); // 30% of 39.99 (printing included, as before) = 11.997
  });

  it('normalizes Lebanese phone numbers like the SQL function', () => {
    for (const p of ['+961 70 123 456', '0096170123456', '70123456', '961-70-123456']) expect(normalizePhone(p)).toBe('70123456');
    expect(normalizePhone('03 123 456')).toBe('3123456');
    expect(normalizePhone('')).toBeNull();
  });
});
