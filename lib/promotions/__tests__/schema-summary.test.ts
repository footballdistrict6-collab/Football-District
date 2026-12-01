import { describe, expect, it } from 'vitest';
import { PromotionInputSchema, parsePromotionRow } from '../schema';
import { TEMPLATES } from '../presets';
import { summarizePromotion } from '../summary';

describe('schema', () => {
  it('every template is valid', () => {
    for (const t of TEMPLATES) {
      const draft = t.build();
      const p = PromotionInputSchema.safeParse(draft.trigger === 'code' ? { ...draft, code: 'TEST' } : draft);
      expect(p.success, `${t.id}: ${p.success ? '' : p.error.message}`).toBe(true);
    }
  });

  it('code is required for code promos and forbidden for automatic ones', () => {
    const actions = [{ type: 'free_shipping' as const }];
    expect(PromotionInputSchema.safeParse({ name: 'x', trigger: 'code', actions }).success).toBe(false);
    expect(PromotionInputSchema.safeParse({ name: 'x', trigger: 'automatic', code: 'ABC', actions }).success).toBe(false);
    const ok = PromotionInputSchema.parse({ name: 'x', trigger: 'code', code: 'summer-26', actions });
    expect(ok.code).toBe('SUMMER-26');
  });

  it('rejects bad rules with readable paths', () => {
    const bad = PromotionInputSchema.safeParse({
      name: 'x',
      trigger: 'automatic',
      actions: [
        {
          type: 'tiered',
          basis: 'quantity',
          tiers: [
            { min: 3, reward: { type: 'percent_off', percent: 15 } },
            { min: 2, reward: { type: 'percent_off', percent: 10 } },
          ],
        },
      ],
    });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues[0].message).toBe('Tiers must be in increasing order');

    expect(PromotionInputSchema.safeParse({ name: 'x', trigger: 'automatic', actions: [] }).success).toBe(false);
    expect(
      PromotionInputSchema.safeParse({
        name: 'x',
        trigger: 'automatic',
        actions: [{ type: 'percentage_off', percent: 120 }],
      }).success,
    ).toBe(false);
  });

  it('parses a DB row (numeric strings, timestamps with offsets)', () => {
    const r = parsePromotionRow({
      id: 'abc',
      name: 'Row',
      trigger: 'automatic',
      code: null,
      is_active: true,
      priority: 0,
      stackable: false,
      max_discount_amount: '15.00',
      starts_at: '2026-12-01T21:24:29.937123+00:00',
      ends_at: null,
      conditions: [],
      actions: [{ type: 'free_shipping' }],
      schema_version: 1,
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.promotion.max_discount_amount).toBe(15);
  });
});

describe('summaries', () => {
  it('Full Kit', () => {
    const t = TEMPLATES.find((x) => x.id === 'full_kit')!.build();
    expect(summarizePromotion(PromotionInputSchema.parse(t))).toBe(
      'Buy a jersey + shorts + socks for $60.00 (same team), printing not included',
    );
  });

  it('uses names for clubs and lists conditions', () => {
    const p = PromotionInputSchema.parse({
      name: 'RM',
      trigger: 'automatic',
      conditions: [{ type: 'cart_subtotal', min: 50 }, { type: 'first_order_only' }],
      actions: [{ type: 'percentage_off', percent: 20, target: { clubIds: ['c1'], kitTypes: ['home'], categories: ['Kits'] }, customization: 'include' }],
      max_discount_amount: 25,
    });
    expect(summarizePromotion(p, { clubs: { c1: 'Real Madrid' } })).toBe(
      '20% off any Real Madrid home Kits, printing included · min. spend $50.00 · first order only · max. discount $25.00',
    );
  });

  it('classic presets read naturally', () => {
    const byId = (id: string) => {
      const d = TEMPLATES.find((t) => t.id === id)!.build();
      return summarizePromotion(PromotionInputSchema.parse(d.trigger === 'code' ? { ...d, code: 'XX' } : d));
    };
    expect(byId('b1g1_fixed')).toBe('Buy 1 any item, get 1 any item for $9.99, printing not included');
    expect(byId('size_clearance')).toBe('30% off any item in size XS or XXL, printing not included');
    expect(byId('free_shipping')).toBe('Free shipping · min. spend $50.00');
  });
});
