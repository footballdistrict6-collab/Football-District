/**
 * Human-readable text for promotions: the admin list/review summary, storefront
 * descriptions and the engine's customer messages all come from here, so they
 * always describe the rules that are actually stored.
 */
import type { Action, Condition, ItemFilter, LeafCondition, PromotionInput, Reward } from './schema';
import { formatMoney } from './money';

/** Optional id → display-name maps so summaries say "Real Madrid", not an id. */
export interface NameLookup {
  products?: Record<string, string>;
  variants?: Record<string, string>;
  clubs?: Record<string, string>;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const KIT_LABEL: Record<string, string> = {
  home: 'home',
  away: 'away',
  third: 'third',
  goalkeeper: 'goalkeeper',
  training: 'training',
  other: 'other',
};

const orList = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`;
const andList = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
const named = (ids: string[], map: Record<string, string> | undefined, fallback: string) => {
  const names = ids.map((id) => map?.[id]).filter((n): n is string => !!n);
  return names.length === ids.length ? orList(names) : `${ids.length} ${fallback}`;
};
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** "any Real Madrid home Kits in size XS or XXL", "any item". */
export function describeFilter(f: ItemFilter | undefined | null, names: NameLookup = {}): string {
  if (!f) return 'any item';

  if (f.productIds?.length) {
    const base = named(f.productIds, names.products, plural(f.productIds.length, 'selected product'));
    return withSuffix(base, f, names);
  }
  if (f.variantIds?.length) {
    return withSuffix(named(f.variantIds, names.variants, plural(f.variantIds.length, 'selected variant')), f, names);
  }

  const words: string[] = [];
  if (f.clubIds?.length) words.push(named(f.clubIds, names.clubs, plural(f.clubIds.length, 'club')));
  if (f.brands?.length) words.push(orList(f.brands));
  if (f.leagues?.length) words.push(orList(f.leagues));
  if (f.seasons?.length) words.push(orList(f.seasons));
  if (f.collections?.length) words.push(orList(f.collections));
  if (f.genders?.length) words.push(orList(f.genders.map((g) => (g === 'men' ? "men's" : g === 'women' ? "women's" : g))));
  if (f.ageGroups?.length) words.push(orList(f.ageGroups));
  if (f.kitTypes?.length) words.push(orList(f.kitTypes.map((k) => KIT_LABEL[k] ?? k)));
  words.push(f.categories?.length ? orList(f.categories) : 'item');

  return withSuffix(`any ${words.join(' ')}`, f, names);
}

function withSuffix(base: string, f: ItemFilter, names: NameLookup): string {
  const s: string[] = [];
  if (f.sizes?.length) s.push(`in size ${orList(f.sizes)}`);
  if (f.colors?.length) s.push(`in ${orList(f.colors)}`);
  if (f.tags?.length) s.push(`tagged ${orList(f.tags)}`);
  if (f.onSale === true) s.push('on sale');
  if (f.onSale === false) s.push('not on sale');
  if (f.minPrice != null && f.maxPrice != null) s.push(`priced ${formatMoney(f.minPrice)}–${formatMoney(f.maxPrice)}`);
  else if (f.minPrice != null) s.push(`priced ${formatMoney(f.minPrice)}+`);
  else if (f.maxPrice != null) s.push(`priced up to ${formatMoney(f.maxPrice)}`);

  const ex: string[] = [];
  if (f.excludeProductIds?.length) ex.push(named(f.excludeProductIds, names.products, 'products'));
  if (f.excludeVariantIds?.length) ex.push(named(f.excludeVariantIds, names.variants, 'variants'));
  if (f.excludeTags?.length) ex.push(`items tagged ${orList(f.excludeTags)}`);
  if (ex.length) s.push(`(excluding ${andList(ex)})`);

  return [base, ...s].join(' ');
}

export function describeReward(r: Reward): string {
  switch (r.type) {
    case 'free':
      return 'free';
    case 'percent_off':
      return `${r.percent}% off`;
    case 'amount_off':
      return `${formatMoney(r.amount)} off`;
    case 'fixed_price':
      return `for ${formatMoney(r.price)}`;
  }
}

function customizationNote(mode: 'exclude' | 'include' | 'free' | undefined): string {
  if (mode === 'include') return ', printing included';
  if (mode === 'free') return ', plus free printing';
  return ', printing not included';
}

export function summarizeAction(a: Action, names: NameLookup = {}): string {
  switch (a.type) {
    case 'percentage_off':
      return `${a.percent}% off ${describeFilter(a.target, names)}${customizationNote(a.customization)}`;
    case 'fixed_off':
      return a.scope === 'per_item'
        ? `${formatMoney(a.amount)} off each ${describeFilter(a.target, names)}${customizationNote(a.customization)}`
        : `${formatMoney(a.amount)} off ${describeFilter(a.target, names)}${customizationNote(a.customization)}`;
    case 'fixed_price':
      return `${describeFilter(a.target, names)} for ${formatMoney(a.price)} each${customizationNote(a.customization)}`;
    case 'buy_x_get_y': {
      const buy = a.buy.label ?? describeFilter(a.buy.filter, names);
      const get = a.get.label ?? describeFilter(a.get.filter, names);
      const repeat = !a.repeat ? ', once per order' : a.maxRepetitions ? `, up to ${a.maxRepetitions}×` : '';
      const which = a.select === 'most_expensive' ? ' (most expensive item discounted)' : '';
      return `Buy ${a.buy.quantity} ${buy}, get ${a.get.quantity} ${get} ${describeReward(a.reward)}${which}${repeat}${customizationNote(a.customization)}`;
    }
    case 'tiered': {
      const f = describeFilter(a.target, names);
      const steps = a.tiers.map((t) => {
        const r = t.reward.type === 'percent_off' ? `${t.reward.percent}% off` : `${formatMoney(t.reward.amount)} off`;
        return a.basis === 'quantity' ? `${t.min}+ items: ${r}` : `spend ${formatMoney(t.min)}: ${r}`;
      });
      return `${f}: ${steps.join(' · ')}${customizationNote(a.customization)}`;
    }
    case 'bundle_price': {
      const slots = a.slots.map((s) => `${s.quantity > 1 ? `${s.quantity}× ` : ''}${s.label ?? describeFilter(s.filter, names)}`);
      return `Buy ${slots.join(' + ')} for ${formatMoney(a.price)}${a.sameTeam ? ' (same team)' : ''}${customizationNote(a.customization)}`;
    }
    case 'team_bundle': {
      const group = a.groupBy === 'product' ? ' of the same design' : a.groupBy === 'club' ? ' of the same team' : '';
      const r = a.reward.type === 'fixed_price' ? `${formatMoney(a.reward.price)} each` : `${describeReward(a.reward)} each`;
      return `${a.minQuantity}+ ${describeFilter(a.target, names)}${group}: ${r}${customizationNote(a.customization)}`;
    }
    case 'free_gift':
      return `Free ${a.label ?? names.products?.[a.productId] ?? 'gift'}${a.quantity > 1 ? ` ×${a.quantity}` : ''}`;
    case 'free_shipping':
      return a.maxAmount ? `Free shipping (up to ${formatMoney(a.maxAmount)})` : 'Free shipping';
    case 'free_customization': {
      const what =
        a.kinds.length === 2 ? 'name, number & patches' : a.kinds[0] === 'name_number' ? 'name & number printing' : 'patches';
      return `Free ${what} on ${describeFilter(a.target, names)}`;
    }
  }
}

function summarizeLeaf(c: LeafCondition, names: NameLookup): string {
  switch (c.type) {
    case 'cart_subtotal': {
      const on = c.filter ? ` on ${c.label ?? describeFilter(c.filter, names)}` : '';
      if (c.min != null && c.max != null) return `spend ${formatMoney(c.min)}–${formatMoney(c.max)}${on}`;
      return c.min != null ? `min. spend ${formatMoney(c.min)}${on}` : `max. spend ${formatMoney(c.max!)}${on}`;
    }
    case 'cart_quantity': {
      const of = c.filter ? ` ${c.label ?? describeFilter(c.filter, names)}` : ' items';
      if (c.min != null && c.max != null) return `${c.min}–${c.max}${of}`;
      return c.min != null ? `at least ${c.min}${of}` : `at most ${c.max}${of}`;
    }
    case 'contains':
      return `bag contains ${c.minQuantity}× ${c.label ?? describeFilter(c.filter, names)}`;
    case 'excludes':
      return c.mode === 'block_cart'
        ? `not valid with ${c.label ?? describeFilter(c.filter, names)} in the bag`
        : `not valid on ${c.label ?? describeFilter(c.filter, names)}`;
    case 'first_order_only':
      return 'first order only';
    case 'logged_in_only':
      return 'signed-in customers only';
    case 'customer_in':
      return 'selected customers only';
    case 'min_orders_count':
      return `customers with ${c.min}+ orders`;
    case 'schedule':
      return describeSchedule(c);
  }
}

export function describeSchedule(c: Extract<LeafCondition, { type: 'schedule' }>): string {
  const days = c.days?.length ? (c.days.length === 7 ? 'every day' : orList([...c.days].sort().map((d) => DAY_NAMES[d]))) : '';
  const time = c.startTime ? `${c.startTime}–${c.endTime}` : '';
  return ['valid', days && `on ${days}`, time].filter(Boolean).join(' ');
}

export function summarizeCondition(c: Condition, names: NameLookup = {}): string {
  if (c.type === 'any_of') return `(${c.conditions.map((x) => summarizeLeaf(x, names)).join(' or ')})`;
  return summarizeLeaf(c, names);
}

type SummarizablePromotion = Pick<PromotionInput, 'actions' | 'conditions'> &
  Partial<Pick<PromotionInput, 'max_discount_amount' | 'trigger' | 'code'>>;

/** e.g. "Buy any Real Madrid Kits + any Shorts + any Socks for $60 (same team), printing not included · min. spend $50". */
export function summarizePromotion(p: SummarizablePromotion, names: NameLookup = {}): string {
  const actions = p.actions.map((a) => summarizeAction(a, names));
  const extras = (p.conditions ?? []).map((c) => summarizeCondition(c, names));
  if (p.max_discount_amount) extras.push(`max. discount ${formatMoney(p.max_discount_amount)}`);
  const head = actions.join(' + ');
  return extras.length ? `${head} · ${extras.join(' · ')}` : head;
}
