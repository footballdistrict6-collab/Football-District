import { describe, expect, it } from 'vitest';
import { applyPromotions } from '../engine';
import { guest, line, lineDiscount, member, promo } from './helpers';

const tenOff = (extra: Parameters<typeof promo>[0] extends infer P ? Partial<P> : never = {}) =>
  promo({ actions: [{ type: 'percentage_off', percent: 10 }], ...extra });

describe('conditions', () => {
  it('minimum order: clear reason and a near-miss hint when close', () => {
    const p = tenOff({ conditions: [{ type: 'cart_subtotal', min: 50 }] });
    const far = applyPromotions([line({ price: 20 })], guest, [p]);
    expect(far.cartDiscount).toBe(0);
    expect(far.rejectedPromos[0].reason).toBe('Minimum order is $50.00');
    expect(far.nearMisses).toHaveLength(0);

    const close = applyPromotions([line({ price: 45 })], guest, [p]);
    expect(close.nearMisses[0].text).toBe('Spend $5.00 more to unlock this offer');

    expect(applyPromotions([line({ price: 50 })], guest, [p]).cartDiscount).toBe(5);
  });

  it('maximum subtotal and quantity bounds', () => {
    const p = tenOff({ conditions: [{ type: 'cart_subtotal', max: 100 }, { type: 'cart_quantity', min: 2 }] });
    expect(applyPromotions([line({ price: 30, qty: 2 })], guest, [p]).cartDiscount).toBe(6);
    expect(applyPromotions([line({ price: 60, qty: 2 })], guest, [p]).rejectedPromos[0].reason).toBe('Only valid on orders up to $100.00');
    expect(applyPromotions([line({ price: 30 })], guest, [p]).rejectedPromos[0].reason).toBe('Requires at least 2 items in your bag');
  });

  it('contains: at least 1 jersey + 1 shorts', () => {
    const p = tenOff({
      conditions: [
        { type: 'contains', filter: { categories: ['Kits'] }, label: 'jersey' },
        { type: 'contains', filter: { tags: ['shorts'] }, label: 'shorts' },
      ],
    });
    const only = applyPromotions([line({ price: 40 })], guest, [p]);
    expect(only.rejectedPromos[0].reason).toBe('Requires 1 × shorts in your bag');
    expect(only.nearMisses[0]).toMatchObject({ missingQuantity: 1, filter: { tags: ['shorts'] } });
    const both = applyPromotions([line({ price: 40 }), line({ price: 20, category: 'Shorts', tags: ['shorts'] })], guest, [p]);
    expect(both.cartDiscount).toBe(6);
  });

  it('excludes (ignore_items): new-season kits are neither counted nor discounted', () => {
    const p = tenOff({
      conditions: [
        { type: 'excludes', filter: { seasons: ['2026-2027'] }, label: 'new-season kits' },
        { type: 'cart_subtotal', min: 50 },
      ],
    });
    // only the old kit counts toward the minimum → fails
    const r1 = applyPromotions([line({ price: 40 }), line({ price: 90, season: '2026-2027' })], guest, [p]);
    expect(r1.cartDiscount).toBe(0);
    expect(r1.rejectedPromos[0].reason).toBe('Minimum order is $50.00');

    const r2 = applyPromotions([line({ id: 'old', price: 60 }), line({ id: 'new', price: 90, season: '2026-2027' })], guest, [p]);
    expect(lineDiscount(r2, 'old')).toBe(6);
    expect(lineDiscount(r2, 'new')).toBe(0);
  });

  it('excludes: only excluded items in the bag → "Not valid on …"', () => {
    const p = tenOff({ conditions: [{ type: 'excludes', filter: { onSale: true }, label: 'items already on sale' }] });
    const r = applyPromotions([line({ price: 20, compareAtPrice: 30 })], guest, [p]);
    expect(r.rejectedPromos[0].reason).toBe('Not valid on items already on sale');
  });

  it('excludes (block_cart): any such item blocks the promo', () => {
    const p = tenOff({ conditions: [{ type: 'excludes', mode: 'block_cart', filter: { categories: ['Mystery Drop'] }, label: 'Mystery Drops' }] });
    const r = applyPromotions([line({ price: 40 }), line({ price: 30, category: 'Mystery Drop' })], guest, [p]);
    expect(r.cartDiscount).toBe(0);
    expect(r.rejectedPromos[0].reason).toBe('Not valid with Mystery Drops in your bag');
  });

  it('customer conditions', () => {
    const cart = [line({ price: 50 })];
    const first = tenOff({ conditions: [{ type: 'first_order_only' }] });
    expect(applyPromotions(cart, guest, [first]).cartDiscount).toBe(5);
    expect(applyPromotions(cart, member(), [first]).rejectedPromos[0].reason).toBe('Only valid on your first order');

    const loggedIn = tenOff({ conditions: [{ type: 'logged_in_only' }] });
    expect(applyPromotions(cart, guest, [loggedIn]).rejectedPromos[0].reason).toBe('Sign in to use this offer');
    expect(applyPromotions(cart, member(), [loggedIn]).cartDiscount).toBe(5);

    const vip = tenOff({ conditions: [{ type: 'customer_in', emails: ['FAN@example.com'] }] });
    expect(applyPromotions(cart, member(), [vip]).cartDiscount).toBe(5);
    expect(applyPromotions(cart, member({ email: 'other@example.com', userId: 'u2' }), [vip]).cartDiscount).toBe(0);

    const loyal = tenOff({ conditions: [{ type: 'min_orders_count', min: 5 }] });
    expect(applyPromotions(cart, member(), [loyal]).rejectedPromos[0].reason).toBe('Available after 5 orders');
    expect(applyPromotions(cart, member({ ordersCount: 5 }), [loyal]).cartDiscount).toBe(5);
  });

  it('schedule: weekend-only, in Beirut time', () => {
    const p = tenOff({ conditions: [{ type: 'schedule', days: [0, 6] }] });
    const cart = [line({ price: 50 })];
    // Friday 2026-12-04 22:30 UTC = Saturday 00:30 in Beirut (UTC+2)
    expect(applyPromotions(cart, guest, [p], { now: new Date('2026-12-04T22:30:00Z') }).cartDiscount).toBe(5);
    // Friday 2026-12-04 12:00 UTC = Friday in Beirut
    const fri = applyPromotions(cart, guest, [p], { now: new Date('2026-12-04T12:00:00Z') });
    expect(fri.cartDiscount).toBe(0);
    expect(fri.rejectedPromos[0].reason).toBe('Only valid on Sun or Sat');
  });

  it('schedule: match-day window that crosses midnight', () => {
    const p = tenOff({ conditions: [{ type: 'schedule', startTime: '21:00', endTime: '02:00', timezone: 'UTC' }] });
    const cart = [line({ price: 50 })];
    expect(applyPromotions(cart, guest, [p], { now: new Date('2026-12-04T23:00:00Z') }).cartDiscount).toBe(5);
    expect(applyPromotions(cart, guest, [p], { now: new Date('2026-12-05T01:59:00Z') }).cartDiscount).toBe(5);
    expect(applyPromotions(cart, guest, [p], { now: new Date('2026-12-05T02:00:00Z') }).cartDiscount).toBe(0);
  });

  it('any_of: first order OR 5+ orders', () => {
    const p = tenOff({ conditions: [{ type: 'any_of', conditions: [{ type: 'first_order_only' }, { type: 'min_orders_count', min: 5 }] }] });
    const cart = [line({ price: 50 })];
    expect(applyPromotions(cart, guest, [p]).cartDiscount).toBe(5);
    expect(applyPromotions(cart, member({ ordersCount: 6 }), [p]).cartDiscount).toBe(5);
    expect(applyPromotions(cart, member({ ordersCount: 2 }), [p]).cartDiscount).toBe(0);
  });

  it('a custom message overrides the default reason', () => {
    const p = tenOff({ conditions: [{ type: 'cart_subtotal', min: 100, message: 'Spend $100 to unlock VIP pricing' }] });
    expect(applyPromotions([line({ price: 10 })], guest, [p]).rejectedPromos[0].reason).toBe('Spend $100 to unlock VIP pricing');
  });
});

describe('codes', () => {
  const coded = (extra: Record<string, unknown> = {}) =>
    promo({ trigger: 'code', code: 'save10', actions: [{ type: 'percentage_off', percent: 10 }], ...extra }, 'code-promo');
  const cart = [line({ price: 50 })];

  it('is case-insensitive and only applies when entered', () => {
    expect(applyPromotions(cart, guest, [coded()]).cartDiscount).toBe(0);
    const r = applyPromotions(cart, guest, [coded()], { code: ' Save10 ' });
    expect(r.cartDiscount).toBe(5);
    expect(r.code).toEqual({ code: 'SAVE10', ok: true, promotionId: 'code-promo' });
  });

  it('unknown code', () => {
    const r = applyPromotions(cart, guest, [coded()], { code: 'NOPE' });
    expect(r.code).toMatchObject({ ok: false, reason: 'Invalid promo code' });
    expect(r.messages[0]).toMatchObject({ kind: 'error', text: 'Invalid promo code' });
  });

  it.each([
    [{ is_active: false }, 'This code is no longer active'],
    [{ starts_at: '2027-01-01T00:00:00Z' }, "This code isn't active yet"],
    [{ ends_at: '2026-11-30T00:00:00Z' }, 'This code has expired'],
  ])('window %o → %s', (extra, reason) => {
    const r = applyPromotions(cart, guest, [coded(extra)], { code: 'SAVE10', now: new Date('2026-12-01T12:00:00Z') });
    expect(r.code).toMatchObject({ ok: false, reason });
  });

  it('usage limits (total and per customer)', () => {
    const total = { ...coded({ usage_limit_total: 100 }), usage: { total: 100, customer: 0 } };
    expect(applyPromotions(cart, guest, [total], { code: 'SAVE10' }).code?.reason).toBe('This code has reached its usage limit');
    const per = { ...coded({ usage_limit_per_customer: 1 }), usage: { total: 5, customer: 1 } };
    expect(applyPromotions(cart, member(), [per], { code: 'SAVE10' }).code?.reason).toBe("You've already used this code");
    const ok = { ...coded({ usage_limit_per_customer: 1 }), usage: { total: 5, customer: 0 } };
    expect(applyPromotions(cart, member(), [ok], { code: 'SAVE10' }).code?.ok).toBe(true);
  });

  it('valid code but nothing in the bag qualifies', () => {
    const p = coded({ actions: [{ type: 'percentage_off', percent: 10, target: { categories: ['Boots'] } }] });
    const r = applyPromotions(cart, guest, [p], { code: 'SAVE10' });
    expect(r.code).toMatchObject({ ok: false, reason: 'No items in your bag qualify for this offer' });
  });
});

describe('stacking & priority', () => {
  const cart = () => [line({ id: 'a', price: 100 })];

  it('stackable promos chain in priority order, each on the remaining price', () => {
    const fixed = promo({ stackable: true, priority: 10, actions: [{ type: 'fixed_off', amount: 20 }] }, 'fixed');
    const pct = promo({ stackable: true, priority: 5, actions: [{ type: 'percentage_off', percent: 10 }] }, 'pct');
    const r = applyPromotions(cart(), guest, [pct, fixed]);
    // fixed first: 100 → 80, then 10% of 80 = 8
    expect(r.cartDiscount).toBe(28);
    expect(r.appliedPromos.map((p) => [p.id, p.discount])).toEqual([
      ['fixed', 20],
      ['pct', 8],
    ]);
    expect(r.lineDiscounts[0].allocations).toEqual([
      { promotionId: 'fixed', amount: 20 },
      { promotionId: 'pct', amount: 8 },
    ]);

    const swapped = applyPromotions(cart(), guest, [
      { ...pct, priority: 10 },
      { ...fixed, priority: 5 },
    ]);
    expect(swapped.cartDiscount).toBe(30); // 10 + 20
  });

  it('a non-stackable promo applies alone; the better deal for the customer wins', () => {
    const auto = promo({ name: 'Auto 10%', stackable: true, actions: [{ type: 'percentage_off', percent: 10 }] }, 'auto');
    const ship = promo({ name: 'Free shipping', stackable: true, actions: [{ type: 'free_shipping' }] }, 'ship');
    const code = promo({ name: 'SAVE25', trigger: 'code', code: 'SAVE25', actions: [{ type: 'percentage_off', percent: 25 }] }, 'code');

    const r = applyPromotions(cart(), guest, [auto, ship, code], { code: 'SAVE25', shipping: 4 });
    expect(r.appliedPromos.map((p) => p.id)).toEqual(['code']);
    expect(r.cartDiscount).toBe(25);
    expect(r.shippingDiscount).toBe(0);
    expect(r.rejectedPromos.find((p) => p.id === 'auto')?.reason).toMatch(/Can't be combined with "SAVE25"/);

    // A weak non-stackable code loses to the stackable automatic promos
    const weak = promo({ name: 'SAVE5', trigger: 'code', code: 'SAVE5', actions: [{ type: 'percentage_off', percent: 5 }] }, 'weak');
    const r2 = applyPromotions(cart(), guest, [auto, ship, weak], { code: 'SAVE5', shipping: 4 });
    expect(r2.appliedPromos.map((p) => p.id).sort()).toEqual(['auto', 'ship']);
    expect(r2.code).toMatchObject({ ok: false });
    expect(r2.code?.reason).toMatch(/Can't be combined with "Auto 10%", "Free shipping"\. We applied the better offer\./);
  });

  it('on a tie, the entered code wins', () => {
    const auto = promo({ name: 'Auto', actions: [{ type: 'percentage_off', percent: 10 }] }, 'auto');
    const code = promo({ name: 'CODE', trigger: 'code', code: 'TEN', actions: [{ type: 'percentage_off', percent: 10 }] }, 'code');
    const r = applyPromotions(cart(), guest, [auto, code], { code: 'TEN' });
    expect(r.appliedPromos.map((p) => p.id)).toEqual(['code']);
    expect(r.code?.ok).toBe(true);
  });

  it('max_discount_amount caps a promo and still splits exactly across lines', () => {
    const p = promo({ max_discount_amount: 10, actions: [{ type: 'percentage_off', percent: 50 }] });
    const r = applyPromotions([line({ id: 'a', price: 33.33 }), line({ id: 'b', price: 33.33 }), line({ id: 'c', price: 33.34 })], guest, [p]);
    expect(r.cartDiscount).toBe(10);
    const cents = r.lineDiscounts.map((l) => Math.round(l.discount * 100));
    expect(cents.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it('stacked promos never push a line below zero', () => {
    const a = promo({ stackable: true, priority: 2, actions: [{ type: 'percentage_off', percent: 80 }] });
    const b = promo({ stackable: true, priority: 1, actions: [{ type: 'fixed_off', amount: 50 }] });
    const r = applyPromotions([line({ price: 40 })], guest, [a, b], { shipping: 4 });
    expect(r.cartDiscount).toBe(40);
    expect(r.total).toBe(4);
    expect(r.lineDiscounts[0].total).toBe(0);
  });
});

describe('random carts (invariants)', () => {
  // deterministic PRNG
  let s = 42;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

  const promos = [
    promo({ stackable: true, priority: 3, actions: [{ type: 'percentage_off', percent: 17, customization: 'include' }] }),
    promo({ stackable: true, priority: 2, actions: [{ type: 'buy_x_get_y', buy: { quantity: 2 }, get: { quantity: 1 }, reward: { type: 'percent_off', percent: 33 } }] }),
    promo({ stackable: true, priority: 1, max_discount_amount: 7.77, actions: [{ type: 'fixed_off', amount: 13.13, customization: 'free' }] }),
    promo({
      stackable: true,
      actions: [{ type: 'bundle_price', price: 41.99, slots: [{ filter: { categories: ['Kits'] } }, { filter: { categories: ['Equipment'] } }] }],
    }),
  ];

  it('line discounts sum to the cart discount, nothing negative, totals consistent', () => {
    for (let n = 0; n < 300; n++) {
      const cart = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) =>
        line({
          id: `r${n}-${i}`,
          price: Math.round(rnd() * 8000) / 100,
          qty: 1 + Math.floor(rnd() * 4),
          category: pick(['Kits', 'Equipment', 'Boots']),
          print: rnd() < 0.3 ? 5 : undefined,
        }),
      );
      const r = applyPromotions(cart, guest, promos, { shipping: 4 });
      const cents = (x: number) => Math.round(x * 100);
      const lineSum = r.lineDiscounts.reduce((a, l) => a + cents(l.discount), 0);
      expect(lineSum).toBe(cents(r.cartDiscount));
      for (const l of r.lineDiscounts) {
        expect(l.discount).toBeGreaterThanOrEqual(0);
        expect(l.total).toBeGreaterThanOrEqual(0);
        expect(cents(l.subtotal) - cents(l.discount)).toBe(cents(l.total));
        const allocSum = l.allocations.reduce((a, x) => a + cents(x.amount), 0);
        expect(allocSum).toBe(cents(l.discount));
      }
      const capped = r.appliedPromos.find((p) => p.id === promos[2].id);
      if (capped) expect(capped.discount).toBeLessThanOrEqual(7.77);
      expect(cents(r.total)).toBe(cents(r.subtotal) - cents(r.cartDiscount) + cents(r.shipping) - cents(r.shippingDiscount));
    }
  });
});
