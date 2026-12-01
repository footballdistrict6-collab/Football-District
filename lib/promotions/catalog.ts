/**
 * Maps catalog rows (products / product_variants / clubs) to the attributes the
 * engine filters on. Used by the admin builder (match counts, test cart) and by the
 * server pricing endpoint, so both see items the same way.
 */
import type { ItemAttributes } from './filter';
import type { ItemFilter } from './schema';
import { matchesFilter } from './filter';

export interface CatalogProduct {
  id: string;
  title: string;
  price: number | string;
  category: string | null;
  club_id?: string | null;
  league?: string | null;
  season?: string | null;
  brand?: string | null;
  kit_type?: string | null;
  gender?: string | null;
  age_group?: string | null;
  collections?: string[] | null;
  tags?: string[] | null;
  compare_at_price?: number | string | null;
  in_stock?: boolean | null;
  image_url?: string | null;
}

export interface CatalogVariant {
  id: number | string;
  product_id: string;
  size: string | null;
  color?: string | null;
  price_override?: number | string | null;
  stock_quantity?: number | null;
}

export interface CatalogClub {
  id: string;
  name: string;
  league_id?: string | null;
}

const num = (v: number | string | null | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Unit price of a variant in dollars (variant override, else product price). */
export const variantPrice = (p: CatalogProduct, v?: CatalogVariant | null) =>
  num(v?.price_override) ?? num(p.price) ?? 0;

export function toItemAttributes(p: CatalogProduct, v?: CatalogVariant | null): ItemAttributes {
  return {
    productId: String(p.id),
    variantId: v ? String(v.id) : `${p.id}:default`,
    category: p.category ?? null,
    brand: p.brand ?? null,
    clubId: p.club_id ?? null,
    league: p.league ?? null,
    kitType: p.kit_type ?? null,
    season: p.season ?? null,
    collections: p.collections ?? [],
    gender: p.gender ?? null,
    ageGroup: p.age_group ?? null,
    size: v?.size ?? null,
    color: v?.color ?? null,
    tags: p.tags ?? [],
    unitPrice: variantPrice(p, v),
    compareAtPrice: num(p.compare_at_price),
  };
}

/** How many products / variants of the catalog a filter selects (admin "12 products match"). */
export function countMatches(
  filter: ItemFilter | undefined,
  products: CatalogProduct[],
  variantsByProduct: Map<string, CatalogVariant[]>,
): { products: number; variants: number } {
  let productCount = 0;
  let variantCount = 0;
  for (const p of products) {
    const vs = variantsByProduct.get(String(p.id));
    const list = vs && vs.length ? vs : [null];
    const n = list.filter((v) => matchesFilter(toItemAttributes(p, v), filter)).length;
    if (n > 0) productCount++;
    variantCount += vs && vs.length ? n : 0;
  }
  return { products: productCount, variants: variantCount };
}

export function groupVariants(variants: CatalogVariant[]): Map<string, CatalogVariant[]> {
  const m = new Map<string, CatalogVariant[]>();
  for (const v of variants) {
    const k = String(v.product_id);
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  }
  return m;
}
