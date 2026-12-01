import { describe, expect, it } from 'vitest';
import { applyPromotions } from '../engine';
import { guest, line, lineDiscount, promo } from './helpers';

const run = (cart: ReturnType<typeof line>[], promos: ReturnType<typeof promo>[], opts = {}) =>
  applyPromotions(cart, guest, promos, opts);

describe('percentage_off', () => {
  it('discounts only matching categories', () => {
    const r = run(
      [line({ id: 'kit', price: 30 }), line({ id: 'boot', price: 80, category: 'Boots' })],
      [promo({ actions: [{ type: 'percentage_off', percent: 20, target: { categories: ['kits'] } }] })],
    );
    expect(lineDiscount(r, 'kit')).toBe(6);
    expect(lineDiscount(r, 'boot')).toBe(0);
    expect(r.cartDiscount).toBe(6);
    expect(r.total).toBe(104);
  });

  it('rounds to cents and line discounts add up exactly to the total', () => {
    const r = run(
      [line({ id: 'a', price: 9.99, qty: 3 }), line({ id: 'b', price: 0.35 }), line({ id: 'c', price: 1.11 })],
      [promo({ actions: [{ type: 'percentage_off', percent: 15 }] })],
    );
    // exact: (29.97 + 0.35 + 1.11) * 0.15 = 4.7145 → 4.71
    expect(r.cartDiscount).toBe(4.71);
    const sumLines = r.lineDiscounts.reduce((s, l) => s + Math.round(l.discount * 100), 0);
    expect(sumLines).toBe(471);
    for (const l of r.lineDiscounts) expect(Number.isInteger(Math.round(l.discount * 100))).toBe(true);
  });
});

describe('fixed_off', () => {
  it('spreads a cart amount proportionally and never exceeds the items', () => {
    const r = run(
      [line({ id: 'a', price: 30 }), line({ id: 'b', price: 10 })],
      [promo({ actions: [{ type: 'fixed_off', amount: 10 }] })],
    );
    expect(lineDiscount(r, 'a')).toBe(7.5);
    expect(lineDiscount(r, 'b')).toBe(2.5);

    const big = run([line({ id: 'a', price: 30 })], [promo({ actions: [{ type: 'fixed_off', amount: 100 }] })], { shipping: 4 });
    expect(big.cartDiscount).toBe(30);
    expect(big.total).toBe(4); // items can't go below 0; shipping still charged
  });

  it('per_item takes the amount off each unit (capped at the unit price)', () => {
    const r = run(
      [line({ id: 'a', price: 30, qty: 2 }), line({ id: 'b', price: 3 })],
      [promo({ actions: [{ type: 'fixed_off', amount: 5, scope: 'per_item' }] })],
    );
    expect(lineDiscount(r, 'a')).toBe(10);
    expect(lineDiscount(r, 'b')).toBe(3);
  });
});

describe('fixed_price', () => {
  it('makes each matching item cost the price (never raises a price)', () => {
    const r = run(
      [line({ id: 'a', price: 30, qty: 2 }), line({ id: 'cheap', price: 12 })],
      [promo({ actions: [{ type: 'fixed_price', price: 15 }] })],
    );
    expect(lineDiscount(r, 'a')).toBe(30);
    expect(lineDiscount(r, 'cheap')).toBe(0);
  });
});

describe('buy_x_get_y', () => {
  const b1g1 = () =>
    promo({
      actions: [{ type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'free' } }],
    });

  it('B1G1: the cheaper item of a pair is free', () => {
    const r = run([line({ id: 'a', price: 30 }), line({ id: 'b', price: 25 })], [b1g1()]);
    expect(lineDiscount(r, 'b')).toBe(25);
    expect(lineDiscount(r, 'a')).toBe(0);
  });

  it('repeats: the cheapest half is free (5 items → 2 free)', () => {
    const r = run(
      [line({ id: 'a', price: 50 }), line({ id: 'b', price: 40 }), line({ id: 'c', price: 30 }), line({ id: 'd', price: 20 }), line({ id: 'e', price: 10 })],
      [b1g1()],
    );
    expect(r.cartDiscount).toBe(30); // 10 + 20
    expect(lineDiscount(r, 'e')).toBe(10);
    expect(lineDiscount(r, 'd')).toBe(20);
  });

  it('respects maxRepetitions and repeat=false', () => {
    const cart = [line({ id: 'a', price: 40, qty: 4 })];
    const capped = promo({
      actions: [{ type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'free' }, maxRepetitions: 1 }],
    });
    expect(run(cart, [capped]).cartDiscount).toBe(40);
    const once = promo({
      actions: [{ type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'free' }, repeat: false }],
    });
    expect(run(cart, [once]).cartDiscount).toBe(40);
  });

  it('most_expensive selection discounts the priciest eligible item', () => {
    const p = promo({
      actions: [
        { type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'percent_off', percent: 50 }, select: 'most_expensive' },
      ],
    });
    const r = run([line({ id: 'a', price: 60 }), line({ id: 'b', price: 20 })], [p]);
    expect(lineDiscount(r, 'a')).toBe(30);
  });

  it('buy 2 training tops, 3rd free', () => {
    const p = promo({
      actions: [
        { type: 'buy_x_get_y', buy: { filter: { tags: ['training'] }, quantity: 2 }, get: { filter: { tags: ['training'] }, quantity: 1 }, reward: { type: 'free' } },
      ],
    });
    const r = run(
      [line({ id: 'a', price: 25, tags: ['training'] }), line({ id: 'b', price: 22, tags: ['training'] }), line({ id: 'c', price: 20, tags: ['training'] })],
      [p],
    );
    expect(lineDiscount(r, 'c')).toBe(20);
    expect(r.cartDiscount).toBe(20);
  });

  it('buy 1 get 2nd for $X: cheaper item of each pair costs X', () => {
    const p = promo({
      actions: [{ type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'fixed_price', price: 9.99 } }],
    });
    const r = run([line({ id: 'a', price: 24.99, qty: 2 })], [p]);
    expect(r.cartDiscount).toBe(15);
    expect(r.lineDiscounts[0].total).toBe(34.98);
  });

  it('different sets: jersey + free socks, and a hint when socks are missing', () => {
    const p = promo({
      name: 'Jersey + free socks',
      actions: [
        {
          type: 'buy_x_get_y',
          buy: { filter: { categories: ['Kits'] }, quantity: 1, label: 'jersey' },
          get: { filter: { tags: ['socks'] }, quantity: 1, label: 'pair of socks' },
          reward: { type: 'free' },
        },
      ],
    });
    const withSocks = run([line({ id: 'j', price: 30 }), line({ id: 's', price: 6, category: 'Equipment', tags: ['socks'] })], [p]);
    expect(lineDiscount(withSocks, 's')).toBe(6);
    expect(lineDiscount(withSocks, 'j')).toBe(0);

    const noSocks = run([line({ id: 'j', price: 30 })], [p]);
    expect(noSocks.cartDiscount).toBe(0);
    expect(noSocks.nearMisses).toHaveLength(1);
    expect(noSocks.nearMisses[0].text).toBe('Add 1 pair of socks to get it free');
    expect(noSocks.nearMisses[0].filter).toEqual({ tags: ['socks'] });
  });

  it('socks alone do not trigger a jersey+socks offer', () => {
    const p = promo({
      actions: [
        { type: 'buy_x_get_y', buy: { filter: { categories: ['Kits'] }, quantity: 1 }, get: { filter: { tags: ['socks'] }, quantity: 1 }, reward: { type: 'free' } },
      ],
    });
    const r = run([line({ id: 's', price: 6, category: 'Equipment', tags: ['socks'], qty: 2 })], [p]);
    expect(r.cartDiscount).toBe(0);
  });
});

describe('tiered', () => {
  const qtyTiers = () =>
    promo({
      actions: [
        {
          type: 'tiered',
          basis: 'quantity',
          tiers: [
            { min: 2, reward: { type: 'percent_off', percent: 10 } },
            { min: 3, reward: { type: 'percent_off', percent: 15 } },
            { min: 5, reward: { type: 'percent_off', percent: 20 } },
          ],
        },
      ],
    });

  it('applies the highest tier reached', () => {
    expect(run([line({ price: 20, qty: 1 })], [qtyTiers()]).cartDiscount).toBe(0);
    expect(run([line({ price: 20, qty: 2 })], [qtyTiers()]).cartDiscount).toBe(4);
    expect(run([line({ price: 20, qty: 3 })], [qtyTiers()]).cartDiscount).toBe(9);
    expect(run([line({ price: 20, qty: 7 })], [qtyTiers()]).cartDiscount).toBe(28);
  });

  it('hints at the next tier when one item away', () => {
    const r = run([line({ price: 20, qty: 4 })], [qtyTiers()]);
    expect(r.cartDiscount).toBe(12);
    expect(r.nearMisses[0].text).toBe('Add 1 more item to get 20% off');
  });

  it('spend $100 get $15', () => {
    const p = promo({
      actions: [{ type: 'tiered', basis: 'subtotal', tiers: [{ min: 100, reward: { type: 'amount_off', amount: 15 } }] }],
    });
    expect(run([line({ price: 99.99 })], [p]).cartDiscount).toBe(0);
    const r = run([line({ id: 'a', price: 60 }), line({ id: 'b', price: 60 })], [p]);
    expect(r.cartDiscount).toBe(15);
    expect(lineDiscount(r, 'a') + lineDiscount(r, 'b')).toBe(15);
  });
});

describe('bundle_price', () => {
  const fullKit = (sameTeam = true) =>
    promo({
      name: 'Full Kit',
      actions: [
        {
          type: 'bundle_price',
          price: 60,
          sameTeam,
          slots: [
            { filter: { categories: ['Kits'] }, label: 'jersey' },
            { filter: { tags: ['shorts'] }, label: 'shorts' },
            { filter: { tags: ['socks'] }, label: 'socks' },
          ],
        },
      ],
    });
  const jersey = (id: string, club: string, price = 40) => line({ id, price, clubId: club });
  const shorts = (id: string, club: string, price = 20) => line({ id, price, clubId: club, category: 'Shorts', tags: ['shorts'] });
  const socks = (id: string, club: string, price = 10) => line({ id, price, clubId: club, category: 'Equipment', tags: ['socks'] });

  it('prices a complete same-team kit at the bundle price, split across the items', () => {
    const r = run([jersey('j', 'rm'), shorts('sh', 'rm'), socks('so', 'rm')], [fullKit()]);
    expect(r.cartDiscount).toBe(10);
    expect(r.subtotal - r.cartDiscount).toBe(60);
    // proportional split: 40/70, 20/70, 10/70 of $10
    expect(lineDiscount(r, 'j')).toBe(5.71);
    expect(lineDiscount(r, 'sh')).toBe(2.86);
    expect(lineDiscount(r, 'so')).toBe(1.43);
  });

  it('mixed teams do not form a same-team bundle (but do without the rule)', () => {
    const cart = [jersey('j', 'rm'), shorts('sh', 'barca'), socks('so', 'rm')];
    expect(run(cart, [fullKit(true)]).cartDiscount).toBe(0);
    expect(run(cart, [fullKit(false)]).cartDiscount).toBe(10);
  });

  it('picks the complete team when the bag mixes teams, and suggests completing the other', () => {
    const cart = [jersey('j1', 'rm'), shorts('sh1', 'rm'), socks('so1', 'rm'), jersey('j2', 'barca'), shorts('sh2', 'barca')];
    const r = run(cart, [fullKit()]);
    expect(r.cartDiscount).toBe(10);
    expect(lineDiscount(r, 'j2')).toBe(0);
    // the barca set is one pair of socks short, but hints only show for promos that
    // did not apply at all — the bundle already applied once
    expect(r.nearMisses).toHaveLength(0);
  });

  it('hints "complete the kit" with the same club when one item is missing', () => {
    const r = run([jersey('j', 'rm'), shorts('sh', 'rm')], [fullKit()]);
    expect(r.cartDiscount).toBe(0);
    expect(r.nearMisses[0].text).toBe('Add socks from the same team to complete the bundle for $60.00');
    expect(r.nearMisses[0].filter).toEqual({ tags: ['socks'], clubIds: ['rm'] });
  });

  it('repeats for two full kits', () => {
    const r = run(
      [jersey('j', 'rm'), shorts('sh', 'rm'), socks('so', 'rm'), jersey('j2', 'rm', 45), shorts('sh2', 'rm'), socks('so2', 'rm')],
      [fullKit()],
    );
    expect(r.cartDiscount).toBe(25); // (45+20+10-60) + (40+20+10-60)
  });

  it('does nothing when the items already cost less than the bundle price', () => {
    const r = run([jersey('j', 'rm', 20), shorts('sh', 'rm', 10), socks('so', 'rm', 5)], [fullKit()]);
    expect(r.cartDiscount).toBe(0);
  });
});

describe('team_bundle', () => {
  const team = () =>
    promo({
      actions: [{ type: 'team_bundle', target: { categories: ['Kits'] }, minQuantity: 10, groupBy: 'product', reward: { type: 'percent_off', percent: 15 } }],
    });

  it('10+ of the same design across sizes get the discount', () => {
    const r = run(
      [
        line({ id: 's', price: 20, qty: 4, productId: 'home', size: 'S' }),
        line({ id: 'm', price: 20, qty: 6, productId: 'home', size: 'M' }),
        line({ id: 'other', price: 20, qty: 3, productId: 'away' }),
      ],
      [team()],
    );
    expect(r.cartDiscount).toBe(30); // 10 × 20 × 15%
    expect(lineDiscount(r, 'other')).toBe(0);
  });

  it('9 of a design: no discount, hint to add 1 more', () => {
    const r = run([line({ price: 20, qty: 9, productId: 'home' })], [team()]);
    expect(r.cartDiscount).toBe(0);
    expect(r.nearMisses[0].missingQuantity).toBe(1);
    expect(r.nearMisses[0].filter).toEqual({ productIds: ['home'] });
  });
});

describe('free_gift', () => {
  const gift = (conditions: object[] = []) =>
    promo({
      conditions: conditions as never,
      actions: [{ type: 'free_gift', productId: 'scarf', quantity: 1 }],
    });

  it('makes the gift line free when it is in the bag', () => {
    const r = run([line({ id: 'j', price: 40 }), line({ id: 'g', price: 8, productId: 'scarf', gift: true })], [gift()]);
    expect(lineDiscount(r, 'g')).toBe(8);
    expect(r.orphanGiftLineIds).toEqual([]);
  });

  it('suggests the gift when it is not in the bag', () => {
    const r = run([line({ id: 'j', price: 40 })], [gift()]);
    expect(r.gifts).toEqual([expect.objectContaining({ productId: 'scarf', quantity: 1 })]);
    expect(r.appliedPromos).toHaveLength(1);
  });

  it('the gift does not count toward a minimum, and is charged if the promo no longer applies', () => {
    const p = gift([{ type: 'cart_subtotal', min: 45 }]);
    const r = run([line({ id: 'j', price: 40 }), line({ id: 'g', price: 8, productId: 'scarf', gift: true })], [p]);
    expect(r.cartDiscount).toBe(0);
    expect(r.orphanGiftLineIds).toEqual(['g']);
  });

  it('a scarf the customer added themselves is not made free', () => {
    const r = run([line({ id: 'own', price: 8, productId: 'scarf' })], [gift()]);
    expect(lineDiscount(r, 'own')).toBe(0);
  });
});

describe('free_shipping', () => {
  it('removes the shipping fee when conditions pass', () => {
    const p = promo({ conditions: [{ type: 'cart_subtotal', min: 50 }], actions: [{ type: 'free_shipping' }] });
    const r = run([line({ price: 60 })], [p], { shipping: 4 });
    expect(r.shippingDiscount).toBe(4);
    expect(r.total).toBe(60);
    const r2 = run([line({ price: 40 })], [p], { shipping: 4 });
    expect(r2.shippingDiscount).toBe(0);
    expect(r2.total).toBe(44);
  });
});

describe('customisation (printing)', () => {
  const printed = () => [line({ id: 'p', price: 30, print: 5 })];

  it('exclude: printing is charged in full', () => {
    const r = run(printed(), [promo({ actions: [{ type: 'percentage_off', percent: 50, customization: 'exclude' }] })]);
    expect(r.cartDiscount).toBe(15);
    expect(r.total).toBe(20);
  });

  it('include: the discount applies to printing too', () => {
    const r = run(printed(), [promo({ actions: [{ type: 'percentage_off', percent: 50, customization: 'include' }] })]);
    expect(r.cartDiscount).toBe(17.5);
  });

  it('free: item discounted and printing free', () => {
    const r = run(printed(), [promo({ actions: [{ type: 'percentage_off', percent: 50, customization: 'free' }] })]);
    expect(r.cartDiscount).toBe(20);
  });

  it('free_customization: free name & number only', () => {
    const r = run(
      [line({ id: 'p', price: 30, print: 5, patch: 3 }), line({ id: 'plain', price: 30 })],
      [promo({ actions: [{ type: 'free_customization', target: { categories: ['Kits'] }, kinds: ['name_number'] }] })],
    );
    expect(lineDiscount(r, 'p')).toBe(5);
    expect(lineDiscount(r, 'plain')).toBe(0);
  });

  it('BOGO with printing excluded: the free item still pays for its printing', () => {
    const p = promo({
      actions: [{ type: 'buy_x_get_y', buy: { quantity: 1 }, get: { quantity: 1 }, reward: { type: 'free' }, customization: 'exclude' }],
    });
    const r = run([line({ id: 'a', price: 30, print: 5, qty: 2 })], [p]);
    expect(r.cartDiscount).toBe(30);
    expect(r.total).toBe(40);
  });
});

describe('variant-level targeting', () => {
  it('clearance on XS and XXL only', () => {
    const p = promo({ actions: [{ type: 'percentage_off', percent: 40, target: { sizes: ['XS', 'XXL'] } }] });
    const r = run(
      [line({ id: 'xs', price: 30, size: 'XS', productId: 'k' }), line({ id: 'm', price: 30, size: 'M', productId: 'k' }), line({ id: 'xxl', price: 30, size: 'xxl', productId: 'k' })],
      [p],
    );
    expect(lineDiscount(r, 'xs')).toBe(12);
    expect(lineDiscount(r, 'm')).toBe(0);
    expect(lineDiscount(r, 'xxl')).toBe(12);
  });

  it('specific variant ids', () => {
    const p = promo({ actions: [{ type: 'fixed_price', price: 10, target: { variantIds: ['v-red-l'] } }] });
    const r = run([line({ id: 'a', price: 25, variantId: 'v-red-l' }), line({ id: 'b', price: 25, variantId: 'v-blue-l' })], [p]);
    expect(lineDiscount(r, 'a')).toBe(15);
    expect(lineDiscount(r, 'b')).toBe(0);
  });

  it('on-sale filter', () => {
    const p = promo({ actions: [{ type: 'percentage_off', percent: 10, target: { onSale: false } }] });
    const r = run([line({ id: 'sale', price: 20, compareAtPrice: 30 }), line({ id: 'full', price: 30 })], [p]);
    expect(lineDiscount(r, 'sale')).toBe(0);
    expect(lineDiscount(r, 'full')).toBe(3);
  });
});
