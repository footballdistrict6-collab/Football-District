'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { CatalogProduct, CatalogVariant } from '@/lib/promotions/catalog';
import { groupVariants } from '@/lib/promotions/catalog';
import {
  itemFiltersOf,
  offersForProduct,
  parsePublicPromotion,
  usesVariantCriteria,
  type ProductOffer,
  type PublicPromotion,
} from '@/lib/promotions/badges';
import type { NameLookup } from '@/lib/promotions/summary';

interface StoreOffers {
  promotions: PublicPromotion[];
  names: NameLookup;
  /** Loaded only when some offer depends on sizes/colours. */
  variantsByProduct: Map<string, CatalogVariant[]> | null;
  /** Offers that concern a product (pass its variants when you have them). */
  offersFor: (product: CatalogProduct, variants?: CatalogVariant[] | null) => ProductOffer[];
}

let cache: Promise<StoreOffers> | null = null;

async function load(): Promise<StoreOffers> {
  const [{ data: rows }, { data: clubs }] = await Promise.all([
    supabase.from('public_promotions').select('*'),
    supabase.from('clubs').select('id, name'),
  ]);
  const promotions = (rows ?? []).map((r) => parsePublicPromotion(r)).filter((p): p is PublicPromotion => p !== null);
  const names: NameLookup = { clubs: Object.fromEntries((clubs ?? []).map((c) => [String(c.id), String(c.name)])) };

  const needsVariants = promotions.some(
    (p) =>
      itemFiltersOf(p).some(usesVariantCriteria) ||
      p.conditions.some((c) => c.type === 'excludes' && usesVariantCriteria(c.filter)),
  );
  let variantsByProduct: Map<string, CatalogVariant[]> | null = null;
  if (needsVariants) {
    const { data } = await supabase.from('product_variants').select('id, product_id, size, color, price_override, stock_quantity');
    variantsByProduct = groupVariants((data as CatalogVariant[]) ?? []);
  }

  return {
    promotions,
    names,
    variantsByProduct,
    offersFor: (product, variants) =>
      promotions.length === 0
        ? []
        : offersForProduct(product, promotions, variants ?? variantsByProduct?.get(String(product.id)) ?? null, names),
  };
}

/** Active automatic promotions for storefront badges (fetched once per page load). */
export function useStoreOffers(): StoreOffers | null {
  const [offers, setOffers] = useState<StoreOffers | null>(null);
  useEffect(() => {
    let alive = true;
    if (!cache) cache = load().catch((e) => { cache = null; throw e; });
    cache.then((o) => alive && setOffers(o)).catch(() => {});
    return () => { alive = false; };
  }, []);
  return offers;
}
