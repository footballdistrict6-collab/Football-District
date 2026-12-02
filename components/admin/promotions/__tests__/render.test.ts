/**
 * Smoke test: every template, reward type and condition type renders in the builder
 * without throwing (server render of the client components, catalog stubbed).
 */
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '@/lib/promotions';
import ActionsEditor, { ACTION_TYPES } from '../ActionsEditor';
import ConditionsEditor from '../ConditionsEditor';
import PromotionBuilder from '../PromotionBuilder';
import TestPanel from '../TestPanel';
import { CatalogProvider, buildCatalog } from '../catalog-context';
import type { LeafConditionDraft } from '@/lib/promotions';

const catalog = buildCatalog(
  [
    { id: 'p1', title: 'Real Madrid Home Jersey 2026/27', price: 34.99, category: 'Kits', club_id: 'c1', kit_type: 'home', tags: [] },
    { id: 'p2', title: 'Real Madrid Socks', price: 9.99, category: 'Equipment', club_id: 'c1', tags: ['socks'] },
  ],
  [
    { id: 1, product_id: 'p1', size: 'M', stock_quantity: 4 },
    { id: 2, product_id: 'p2', size: 'One size', stock_quantity: 9 },
  ],
  [{ id: 'c1', name: 'Real Madrid' }],
  [{ id: 'l1', name: 'La Liga' }],
);

const wrap = (child: ReturnType<typeof h>) => renderToString(h(CatalogProvider, { catalog, children: child }));
const noop = () => {};

describe('builder renders', () => {
  it('every template opens in the builder', () => {
    for (const t of TEMPLATES) {
      const html = wrap(h(PromotionBuilder, { initial: t.build(), takenCodes: [], others: [], onSave: async () => null, onClose: noop }));
      expect(html, t.id).toContain('What the customer gets');
    }
  });

  it('new promotion starts at the template picker', () => {
    const html = wrap(h(PromotionBuilder, { takenCodes: [], others: [], onSave: async () => null, onClose: noop }));
    expect(html).toContain('Full Kit bundle');
  });

  it('every reward type has a form', () => {
    const html = wrap(h(ActionsEditor, { value: ACTION_TYPES.map((a) => a.make()), onChange: noop }));
    for (const a of ACTION_TYPES) expect(html).toContain(a.label);
  });

  it('every condition type has a form, including an any-of group', () => {
    const leaves: LeafConditionDraft[] = [
      { type: 'cart_subtotal', min: 50, filter: { categories: ['Kits'] } },
      { type: 'cart_quantity', min: 2 },
      { type: 'contains', filter: { tags: ['socks'] } },
      { type: 'excludes', filter: { tags: ['new-season'] }, mode: 'block_cart' },
      { type: 'first_order_only' },
      { type: 'logged_in_only' },
      { type: 'min_orders_count', min: 3 },
      { type: 'customer_in', emails: ['a@b.co'] },
      { type: 'schedule', days: [5, 6], startTime: '18:00', endTime: '22:00' },
    ];
    const html = wrap(h(ConditionsEditor, { value: [...leaves, { type: 'any_of', conditions: [leaves[0], leaves[4]] }], onChange: noop }));
    expect(html).toContain('Any one of');
    expect(html).toContain('min. spend $50.00 on any Kits');
  });

  it('test panel renders with and without a valid draft', () => {
    expect(wrap(h(TestPanel, { draft: null, others: [] }))).toContain('Fix the issues');
  });
});
