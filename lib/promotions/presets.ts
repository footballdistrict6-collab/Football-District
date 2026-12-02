/**
 * Builder templates. Each returns a complete, editable promotion draft. The first
 * six reproduce the old hard-coded offer types; the converter for existing promo
 * codes (legacy.ts) uses the same builders so old and new stay identical.
 */
import type { Action, CustomizationMode, ItemFilter, PromotionDraft } from './schema';

type Draft = PromotionDraft;

const base = (name: string, actions: Action[] | Draft['actions'], extra: Partial<Draft> = {}): Draft => ({
  name,
  trigger: 'code',
  code: null,
  is_active: true,
  priority: 0,
  stackable: false,
  conditions: [],
  actions,
  ...extra,
});

// ---------------------------------------------------------------------------- action builders

export const percentOff = (percent: number, target: ItemFilter = {}, customization: CustomizationMode = 'exclude') =>
  ({ type: 'percentage_off', percent, target, customization }) as const;

export const fixedOff = (amount: number, target: ItemFilter = {}, customization: CustomizationMode = 'exclude') =>
  ({ type: 'fixed_off', amount, scope: 'cart', target, customization }) as const;

export const bogo = (
  buy: number,
  get: number,
  reward: Extract<Action, { type: 'buy_x_get_y' }>['reward'],
  target: ItemFilter = {},
  customization: CustomizationMode = 'exclude',
) =>
  ({
    type: 'buy_x_get_y',
    buy: { filter: target, quantity: buy },
    get: { filter: target, quantity: get },
    reward,
    select: 'cheapest',
    repeat: true,
    customization,
  }) as const;

// ---------------------------------------------------------------------------- templates

export interface PromotionTemplate {
  id: string;
  title: string;
  description: string;
  group: 'classic' | 'football';
  build: () => Draft;
}

export const TEMPLATES: PromotionTemplate[] = [
  {
    id: 'percentage',
    title: 'Discount %',
    description: 'A percentage off selected items.',
    group: 'classic',
    build: () => base('10% off', [percentOff(10)]),
  },
  {
    id: 'fixed',
    title: 'Fixed amount',
    description: 'A fixed amount off the order (or selected items).',
    group: 'classic',
    build: () => base('$10 off', [fixedOff(10)]),
  },
  {
    id: 'b1g1_free',
    title: 'Buy 1 Get 1 Free',
    description: 'In every pair, the cheaper item is free.',
    group: 'classic',
    build: () => base('Buy 1 Get 1 Free', [bogo(1, 1, { type: 'free' })]),
  },
  {
    id: 'bogo_50',
    title: 'Buy 1 Get 1 50% Off',
    description: 'In every pair, the cheaper item is half price.',
    group: 'classic',
    build: () => base('Buy 1 Get 1 50% Off', [bogo(1, 1, { type: 'percent_off', percent: 50 })]),
  },
  {
    id: 'b2g1_free',
    title: 'Buy 2 Get 1 Free',
    description: 'In every three items, the cheapest is free.',
    group: 'classic',
    build: () => base('Buy 2 Get 1 Free', [bogo(2, 1, { type: 'free' })]),
  },
  {
    id: 'b1g1_fixed',
    title: 'Buy 1, Get 2nd for $X',
    description: 'In every pair, the cheaper item costs a fixed price.',
    group: 'classic',
    build: () => base('Buy 1, Get 2nd for $9.99', [bogo(1, 1, { type: 'fixed_price', price: 9.99 })]),
  },
  {
    id: 'full_kit',
    title: 'Full Kit bundle',
    description: 'Jersey + shorts + socks of the same team for one price.',
    group: 'football',
    build: () =>
      base(
        'Full Kit',
        [
          {
            type: 'bundle_price',
            slots: [
              { filter: { categories: ['Kits'] }, quantity: 1, label: 'a jersey' },
              { filter: { tags: ['shorts'] }, quantity: 1, label: 'shorts' },
              { filter: { tags: ['socks'] }, quantity: 1, label: 'socks' },
            ],
            price: 60,
            sameTeam: true,
            select: 'most_expensive',
            repeat: true,
            customization: 'exclude',
          },
        ],
        { trigger: 'automatic', badge_text: 'Complete the kit & save' },
      ),
  },
  {
    id: 'jersey_free_socks',
    title: 'Jersey + free socks',
    description: 'Buy any jersey, get a pair of socks free.',
    group: 'football',
    build: () =>
      base(
        'Jersey + free socks',
        [
          {
            type: 'buy_x_get_y',
            buy: { filter: { categories: ['Kits'] }, quantity: 1, label: 'a jersey' },
            get: { filter: { tags: ['socks'] }, quantity: 1, label: 'pair of socks' },
            reward: { type: 'free' },
            select: 'cheapest',
            repeat: true,
            customization: 'exclude',
          },
        ],
        { trigger: 'automatic', badge_text: 'Free socks with any jersey' },
      ),
  },
  {
    id: 'free_printing',
    title: 'Free printing',
    description: 'Free name & number on any jersey.',
    group: 'football',
    build: () =>
      base('Free name & number', [{ type: 'free_customization', target: { categories: ['Kits'] }, kinds: ['name_number'] }], {
        trigger: 'automatic',
        badge_text: 'Free name & number',
        stackable: true,
      }),
  },
  {
    id: 'team_order',
    title: 'Team order discount',
    description: '10+ jerseys of the same design: % off each (clubs & academies).',
    group: 'football',
    build: () =>
      base(
        'Team order discount',
        [
          {
            type: 'team_bundle',
            target: { categories: ['Kits'] },
            minQuantity: 10,
            groupBy: 'product',
            reward: { type: 'percent_off', percent: 15 },
            customization: 'exclude',
          },
        ],
        { trigger: 'automatic', badge_text: 'Team orders: 15% off 10+' },
      ),
  },
  {
    id: 'size_clearance',
    title: 'Size clearance',
    description: 'Discount on specific sizes only.',
    group: 'football',
    build: () =>
      base('Size clearance', [percentOff(30, { sizes: ['XS', 'XXL'] })], { trigger: 'automatic', badge_text: 'Clearance sizes' }),
  },
  {
    id: 'tiered_spend',
    title: 'Tiered spend',
    description: 'Spend more, save more.',
    group: 'football',
    build: () =>
      base(
        'Spend more, save more',
        [
          {
            type: 'tiered',
            target: {},
            basis: 'subtotal',
            tiers: [
              { min: 100, reward: { type: 'amount_off', amount: 15 } },
              { min: 200, reward: { type: 'amount_off', amount: 35 } },
            ],
            customization: 'exclude',
          },
        ],
        { trigger: 'automatic' },
      ),
  },
  {
    id: 'free_shipping',
    title: 'Free shipping',
    description: 'Free delivery above a minimum order.',
    group: 'football',
    build: () =>
      base('Free shipping over $50', [{ type: 'free_shipping' }], {
        trigger: 'automatic',
        stackable: true,
        conditions: [{ type: 'cart_subtotal', min: 50 }],
      }),
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);
