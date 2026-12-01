import type { ItemFilter } from './schema';

/** What an item filter can look at. Product-level fields + the variant's size/colour. */
export interface ItemAttributes {
  productId: string;
  variantId: string;
  category: string | null;
  brand: string | null;
  clubId: string | null;
  league: string | null;
  kitType: string | null;
  season: string | null;
  collections: string[];
  gender: string | null;
  ageGroup: string | null;
  size: string | null;
  color: string | null;
  tags: string[];
  /** Base unit price in dollars, customisation excluded. */
  unitPrice: number;
  compareAtPrice: number | null;
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

const inList = (value: string | null | undefined, list: readonly string[] | undefined) =>
  !list || list.length === 0 || list.some((x) => norm(x) === norm(value));

const intersects = (values: readonly string[], list: readonly string[] | undefined) =>
  !list || list.length === 0 || values.some((v) => list.some((x) => norm(x) === norm(v)));

export const isOnSale = (a: Pick<ItemAttributes, 'unitPrice' | 'compareAtPrice'>) =>
  a.compareAtPrice != null && a.compareAtPrice > a.unitPrice;

/** True when the item satisfies every criterion the filter sets. An empty filter matches all. */
export function matchesFilter(a: ItemAttributes, f: ItemFilter | undefined | null): boolean {
  if (!f) return true;
  if (f.productIds?.length && !f.productIds.includes(a.productId)) return false;
  if (f.variantIds?.length && !f.variantIds.includes(a.variantId)) return false;
  if (f.excludeProductIds?.includes(a.productId)) return false;
  if (f.excludeVariantIds?.includes(a.variantId)) return false;
  if (!inList(a.category, f.categories)) return false;
  if (!inList(a.brand, f.brands)) return false;
  if (f.clubIds?.length && !(a.clubId && f.clubIds.includes(a.clubId))) return false;
  if (!inList(a.league, f.leagues)) return false;
  if (!inList(a.kitType, f.kitTypes)) return false;
  if (!inList(a.season, f.seasons)) return false;
  if (!intersects(a.collections, f.collections)) return false;
  if (!inList(a.gender, f.genders)) return false;
  if (!inList(a.ageGroup, f.ageGroups)) return false;
  if (!inList(a.size, f.sizes)) return false;
  if (!inList(a.color, f.colors)) return false;
  if (!intersects(a.tags, f.tags)) return false;
  if (f.excludeTags?.length && a.tags.some((t) => f.excludeTags!.some((x) => norm(x) === norm(t)))) return false;
  if (f.minPrice != null && a.unitPrice < f.minPrice) return false;
  if (f.maxPrice != null && a.unitPrice > f.maxPrice) return false;
  if (f.onSale != null && isOnSale(a) !== f.onSale) return false;
  return true;
}

export const isEmptyFilter = (f: ItemFilter | undefined | null) =>
  !f || Object.values(f).every((v) => v == null || (Array.isArray(v) && v.length === 0));
