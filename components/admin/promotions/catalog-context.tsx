'use client';

import React, { createContext, useContext, useMemo } from 'react';
import type { CatalogClub, CatalogProduct, CatalogVariant, NameLookup } from '@/lib/promotions';
import { AGE_GROUPS, GENDERS, KIT_TYPES, groupVariants } from '@/lib/promotions';
import type { PickerOption } from './ui';

export const STORE_CATEGORIES = [
  'Kits', 'Retro Kits', 'Kids', 'Winter Collection', 'Puffer Jackets', 'Full Sets', 'Sweatshirts',
  'Long Sleeves', 'Tracksuits', 'Windbreakers', 'Special Orders', 'Pre-Order', 'Boots', 'Equipment', 'Mystery Drop',
];

export interface Catalog {
  products: CatalogProduct[];
  variants: CatalogVariant[];
  clubs: CatalogClub[];
  leagues: { id: string; name: string }[];
  variantsByProduct: Map<string, CatalogVariant[]>;
  productById: Map<string, CatalogProduct>;
  names: NameLookup;
  options: {
    products: PickerOption[];
    variants: PickerOption[];
    categories: PickerOption[];
    brands: PickerOption[];
    clubs: PickerOption[];
    leagues: PickerOption[];
    kitTypes: PickerOption[];
    seasons: PickerOption[];
    collections: PickerOption[];
    genders: PickerOption[];
    ageGroups: PickerOption[];
    sizes: PickerOption[];
    colors: PickerOption[];
    tags: PickerOption[];
  };
}

const Ctx = createContext<Catalog | null>(null);

const distinct = (xs: (string | null | undefined)[]) =>
  [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
const plain = (xs: string[]): PickerOption[] => xs.map((x) => ({ value: x, label: x }));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL'];
const sizeRank = (s: string) => {
  const i = SIZE_ORDER.indexOf(s.toUpperCase());
  if (i >= 0) return i;
  const n = parseFloat(s);
  return Number.isFinite(n) ? 100 + n : 1000;
};

export function buildCatalog(
  products: CatalogProduct[],
  variants: CatalogVariant[],
  clubs: CatalogClub[],
  leagues: { id: string; name: string }[],
): Catalog {
  const productById = new Map(products.map((p) => [String(p.id), p]));
  const variantsByProduct = groupVariants(variants);
  const clubNames = Object.fromEntries(clubs.map((c) => [c.id, c.name]));
  const productNames = Object.fromEntries(products.map((p) => [String(p.id), p.title]));
  const variantNames = Object.fromEntries(
    variants.map((v) => [String(v.id), `${productById.get(String(v.product_id))?.title ?? 'Product'} — ${v.size ?? '?'}`]),
  );
  const productCountByClub = new Map<string, number>();
  for (const p of products) if (p.club_id) productCountByClub.set(p.club_id, (productCountByClub.get(p.club_id) ?? 0) + 1);

  return {
    products,
    variants,
    clubs,
    leagues,
    variantsByProduct,
    productById,
    names: { products: productNames, variants: variantNames, clubs: clubNames },
    options: {
      products: products
        .map((p) => ({ value: String(p.id), label: p.title, hint: p.category ?? undefined }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      variants: variants
        .map((v) => ({ value: String(v.id), label: variantNames[String(v.id)], hint: `stock ${v.stock_quantity ?? 0}` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      categories: plain(distinct([...STORE_CATEGORIES, ...products.map((p) => p.category)])),
      brands: plain(distinct(products.map((p) => p.brand))),
      clubs: clubs
        .map((c) => ({ value: c.id, label: c.name, hint: `${productCountByClub.get(c.id) ?? 0} products` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      leagues: plain(distinct([...leagues.map((l) => l.name), ...products.map((p) => p.league)])),
      kitTypes: KIT_TYPES.map((k) => ({ value: k, label: cap(k) })),
      seasons: plain(distinct(products.map((p) => p.season))),
      collections: plain(distinct(products.flatMap((p) => p.collections ?? []))),
      genders: GENDERS.map((g) => ({ value: g, label: cap(g) })),
      ageGroups: AGE_GROUPS.map((g) => ({ value: g, label: cap(g) })),
      sizes: plain(distinct(variants.map((v) => v.size)).sort((a, b) => sizeRank(a) - sizeRank(b))),
      colors: plain(distinct(variants.map((v) => v.color))),
      tags: plain(distinct(products.flatMap((p) => p.tags ?? []))),
    },
  };
}

export function CatalogProvider({ catalog, children }: { catalog: Catalog; children: React.ReactNode }) {
  return <Ctx.Provider value={catalog}>{children}</Ctx.Provider>;
}

export function useCatalog(): Catalog {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCatalog outside CatalogProvider');
  return c;
}

/** Memo helper for callers that build the catalog from fetched rows. */
export function useBuiltCatalog(
  products: CatalogProduct[],
  variants: CatalogVariant[],
  clubs: CatalogClub[],
  leagues: { id: string; name: string }[],
) {
  return useMemo(() => buildCatalog(products, variants, clubs, leagues), [products, variants, clubs, leagues]);
}
