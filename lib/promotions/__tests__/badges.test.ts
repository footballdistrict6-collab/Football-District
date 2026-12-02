import { describe, expect, it } from 'vitest';
import { defaultBadge, offersForProduct, parsePublicPromotion } from '../badges';
import { TEMPLATES } from '../presets';

const kit = { id: 'k', title: 'Real Madrid Home 26/27', price: 34.99, category: 'Kits', club_id: 'rm', tags: [] };
const socks = { id: 's', title: 'RM Socks', price: 9.99, category: 'Equipment', club_id: 'rm', tags: ['socks'] };
const boots = { id: 'b', title: 'Predator', price: 120, category: 'Boots', tags: [] };

const pub = (id: string, over: Record<string, unknown>) => {
  const p = parsePublicPromotion({ id, name: id, priority: 0, stackable: false, conditions: [], ...over });
  if (!p) throw new Error(`${id} does not parse`);
  return p;
};
const fromTemplate = (tid: string) => {
  const { trigger: _t, code: _c, ...rest } = TEMPLATES.find((t) => t.id === tid)!.build();
  void _t; void _c;
  return pub(tid, rest);
};

describe('offer badges', () => {
  it('parses rows of the public view (no trigger/code columns)', () => {
    expect(parsePublicPromotion({ id: 'x', name: 'x', actions: [{ type: 'free_shipping' }], conditions: [], priority: 0, stackable: true })).not.toBeNull();
    expect(parsePublicPromotion({ id: 'x', name: 'x', actions: [], conditions: [] })).toBeNull();
  });

  it('bundle badge on every slot item, with the admin badge text', () => {
    const full = fromTemplate('full_kit');
    expect(offersForProduct(kit, [full]).map((o) => o.badge)).toEqual(['Complete the kit & save']);
    expect(offersForProduct(socks, [full])).toHaveLength(1);
    expect(offersForProduct(boots, [full])).toHaveLength(0);
  });

  it('free shipping is store-wide, not a product badge', () => {
    expect(offersForProduct(kit, [fromTemplate('free_shipping')])).toHaveLength(0);
  });

  it('size-only offers: no badge on cards without size data, correct badge with variants', () => {
    const clearance = fromTemplate('size_clearance');
    expect(offersForProduct(kit, [clearance])).toHaveLength(0);
    expect(offersForProduct(kit, [clearance], [{ id: 1, product_id: 'k', size: 'M' }])).toHaveLength(0);
    expect(offersForProduct(kit, [clearance], [{ id: 1, product_id: 'k', size: 'M' }, { id: 2, product_id: 'k', size: 'XXL' }])).toHaveLength(1);
  });

  it('exclusions hide the badge; size-only exclusions are ignored without size data', () => {
    const p = pub('p', {
      actions: [{ type: 'percentage_off', percent: 20, target: { categories: ['Kits'] } }],
      conditions: [{ type: 'excludes', filter: { clubIds: ['rm'] } }],
    });
    expect(offersForProduct(kit, [p])).toHaveLength(0);
    const q = pub('q', {
      actions: [{ type: 'percentage_off', percent: 20, target: { categories: ['Kits'] } }],
      conditions: [{ type: 'excludes', filter: { sizes: ['XS'] } }],
    });
    expect(offersForProduct(kit, [q]).map((o) => o.badge)).toEqual(['20% OFF']);
  });

  it('default labels', () => {
    expect(defaultBadge(fromTemplate('jersey_free_socks'))).toBe('BUY 1 GET 1 FREE');
    expect(defaultBadge({ actions: [{ type: 'bundle_price', slots: [{ filter: {}, quantity: 1 }], price: 60, sameTeam: false, select: 'most_expensive', repeat: true, customization: 'exclude' }] })).toBe('BUNDLE $60.00');
    expect(defaultBadge(fromTemplate('free_printing'))).toBe('FREE PRINTING');
  });
});
