/**
 * Storefront offer badges: which automatic promotions concern a product, and what
 * the badge says. Uses the public_promotions view (active automatic promotions only,
 * never codes). Pure — the hook in lib/usePublicPromotions.ts feeds it.
 */
import type { CatalogProduct, CatalogVariant } from './catalog';
import { toItemAttributes } from './catalog';
import { isEmptyFilter, matchesFilter } from './filter';
import { formatMoney } from './money';
import type { Action, ItemFilter, PromotionInput } from './schema';
import { PromotionInputSchema } from './schema';
import { summarizePromotion, type NameLookup } from './summary';

export interface PublicPromotion extends PromotionInput {
  id: string;
}

/** A row of the public_promotions view → validated promotion (null if it doesn't parse). */
export function parsePublicPromotion(row: Record<string, unknown>): PublicPromotion | null {
  const parsed = PromotionInputSchema.safeParse({ ...row, trigger: 'automatic', code: null, is_active: true });
  return parsed.success ? { ...parsed.data, id: String(row.id) } : null;
}

/** Filters that pick the items an offer is about (reward targets, bundle slots, "bag contains"). */
export function itemFiltersOf(p: Pick<PromotionInput, 'actions' | 'conditions'>): ItemFilter[] {
  const out: ItemFilter[] = [];
  const fromAction = (a: Action) => {
    switch (a.type) {
      case 'percentage_off':
      case 'fixed_off':
      case 'fixed_price':
      case 'tiered':
      case 'team_bundle':
      case 'free_customization':
        out.push(a.target);
        break;
      case 'buy_x_get_y':
        out.push(a.buy.filter, a.get.filter);
        break;
      case 'bundle_price':
        out.push(...a.slots.map((s) => s.filter));
        break;
      case 'free_gift':
      case 'free_shipping':
        break;
    }
  };
  p.actions.forEach(fromAction);
  for (const c of p.conditions) {
    if (c.type === 'contains') out.push(c.filter);
    if (c.type === 'any_of') for (const x of c.conditions) if (x.type === 'contains') out.push(x.filter);
  }
  return out;
}

/** True when a filter looks at sizes/colours/variants (needs variant data to evaluate). */
export const usesVariantCriteria = (f: ItemFilter) =>
  !!(f.sizes?.length || f.colors?.length || f.variantIds?.length || f.excludeVariantIds?.length);

/** Without variants, size/colour/variant criteria can't be checked: drop them. */
const productLevel = (f: ItemFilter): ItemFilter => {
  const { sizes: _s, colors: _c, variantIds: _v, excludeVariantIds: _e, ...rest } = f;
  void _s; void _c; void _v; void _e;
  return rest;
};

/** Short automatic label when the admin didn't write badge text. */
export function defaultBadge(p: Pick<PromotionInput, 'actions'>): string | null {
  const a = p.actions.find((x) => x.type !== 'free_shipping') ?? p.actions[0];
  switch (a?.type) {
    case 'percentage_off':
      return `${a.percent}% OFF`;
    case 'fixed_off':
      return a.scope === 'per_item' ? `${formatMoney(a.amount)} OFF` : `SAVE ${formatMoney(a.amount)}`;
    case 'fixed_price':
      return `NOW ${formatMoney(a.price)}`;
    case 'buy_x_get_y': {
      const r = a.reward;
      const what = r.type === 'free' ? 'FREE' : r.type === 'percent_off' ? `${r.percent}% OFF` : r.type === 'amount_off' ? `${formatMoney(r.amount)} OFF` : formatMoney(r.price);
      return `BUY ${a.buy.quantity} GET ${a.get.quantity} ${what}`;
    }
    case 'bundle_price':
      return `BUNDLE ${formatMoney(a.price)}`;
    case 'tiered':
      return 'BUY MORE, SAVE MORE';
    case 'team_bundle':
      return `TEAM ORDERS ${a.minQuantity}+`;
    case 'free_customization':
      return 'FREE PRINTING';
    case 'free_gift':
      return 'FREE GIFT';
    case 'free_shipping':
      return 'FREE SHIPPING';
    default:
      return null;
  }
}

export interface ProductOffer {
  id: string;
  name: string;
  badge: string;
  summary: string;
  description: string | null;
}

/**
 * Offers that concern this product. With variants (product page) every criterion is
 * checked per size; without (cards) size/colour criteria are ignored.
 */
export function offersForProduct(
  product: CatalogProduct,
  promotions: PublicPromotion[],
  variants: CatalogVariant[] | null = null,
  names: NameLookup = {},
): ProductOffer[] {
  const withVariants = !!variants?.length;
  const attrsList = withVariants ? variants!.map((v) => toItemAttributes(product, v)) : [toItemAttributes(product, null)];
  // Without variant data a size-only filter would become "everything": a positive one
  // then matches nothing (no badge rather than a wrong one), an exclusion is skipped.
  const evaluable = (f: ItemFilter): ItemFilter | null => {
    if (withVariants || !usesVariantCriteria(f)) return f;
    const pl = productLevel(f);
    return isEmptyFilter(pl) ? null : pl;
  };

  const offers: (ProductOffer & { priority: number })[] = [];
  for (const p of promotions) {
    const filters = itemFiltersOf(p);
    if (!filters.length) continue; // store-wide offers (free shipping…) are not product badges
    const wanted = filters.map(evaluable).filter((f): f is ItemFilter => f !== null);
    const excluded = p.conditions
      .filter((c): c is Extract<typeof c, { type: 'excludes' }> => c.type === 'excludes')
      .map((c) => evaluable(c.filter))
      .filter((f): f is ItemFilter => f !== null);
    const relevant = attrsList.some(
      (a) => wanted.some((f) => matchesFilter(a, f)) && !excluded.some((f) => matchesFilter(a, f)),
    );
    if (!relevant) continue;
    offers.push({
      id: p.id,
      name: p.name,
      badge: p.badge_text?.trim() || defaultBadge(p) || p.name,
      summary: summarizePromotion(p, names),
      description: p.description ?? null,
      priority: p.priority,
    });
  }
  return offers.sort((a, b) => b.priority - a.priority).map(({ priority: _p, ...o }) => (void _p, o));
}

/**
 * Product-level match for suggestions ("add socks from the same team"): size/colour
 * criteria are ignored; a filter that is only about sizes suggests nothing.
 */
export function productMatches(product: CatalogProduct, filter: ItemFilter | undefined): boolean {
  if (!filter || isEmptyFilter(filter)) return false;
  const f = usesVariantCriteria(filter) ? productLevel(filter) : filter;
  if (isEmptyFilter(f)) return false;
  return matchesFilter(toItemAttributes(product, null), f);
}
