'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Gift, Lightbulb, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useCartStore } from '@/store/cart';
import type { PricingView } from '@/lib/usePricing';
import type { CatalogProduct, CatalogVariant } from '@/lib/promotions/catalog';
import { productMatches } from '@/lib/promotions/badges';

type Product = CatalogProduct & { image_urls?: string[] | null };

let productsCache: Promise<Product[]> | null = null;
const loadProducts = () =>
  (productsCache ??= Promise.resolve(supabase.from('products').select('*')).then(({ data }) => (data as Product[]) ?? []));

const imageOf = (p: Product) => p.image_urls?.[0] || p.image_url || '';
const inStock = (v: CatalogVariant) => v.stock_quantity == null || Number(v.stock_quantity) > 0;

interface GiftInfo {
  product: Product;
  variants: CatalogVariant[];
}

/**
 * Offers in the bag: "complete the bundle" hints with matching products, and free
 * gifts. Gifts are added automatically when the size is known (or there is only one),
 * otherwise the shopper picks; gift lines are removed when their offer stops applying.
 * Rendered on the cart and checkout pages (the gift sync must run on both).
 */
export default function CartOffers({ pricing, loading, compact = false }: { pricing: PricingView | null; loading: boolean; compact?: boolean }) {
  const items = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const removeGiftLines = useCartStore((s) => s.removeGiftLines);
  const dismissed = useCartStore((s) => s.dismissedGifts);
  const dismissGift = useCartStore((s) => s.dismissGift);

  const [products, setProducts] = useState<Product[] | null>(null);
  const [giftInfo, setGiftInfo] = useState<Record<string, GiftInfo | null>>({});
  const adding = useRef(new Set<string>());

  const gifts = useMemo(() => (pricing?.gifts ?? []).filter((g) => !dismissed.includes(g.productId)), [pricing, dismissed]);
  const hints = pricing?.nearMisses ?? [];
  const wantsProducts = hints.some((h) => h.filter);

  // catalog for suggestions
  useEffect(() => {
    if (!wantsProducts || products) return;
    let alive = true;
    loadProducts().then((p) => alive && setProducts(p)).catch(() => {});
    return () => { alive = false; };
  }, [wantsProducts, products]);

  // gift product + sizes
  useEffect(() => {
    const missing = gifts.map((g) => g.productId).filter((id) => !(id in giftInfo));
    if (!missing.length) return;
    let alive = true;
    Promise.all(
      missing.map(async (id) => {
        const [{ data: product }, { data: variants }] = await Promise.all([
          supabase.from('products').select('*').eq('id', id).maybeSingle(),
          supabase.from('product_variants').select('*').eq('product_id', id).order('id'),
        ]);
        return [id, product && product.in_stock !== false ? { product: product as Product, variants: (variants as CatalogVariant[]) ?? [] } : null] as const;
      }),
    ).then((entries) => alive && setGiftInfo((g) => ({ ...g, ...Object.fromEntries(entries) })));
    return () => { alive = false; };
  }, [gifts, giftInfo]);

  const addGift = (info: GiftInfo, v: CatalogVariant, quantity: number) => {
    const id = `gift-${info.product.id}-${v.id}`;
    if (adding.current.has(id) || items.some((i) => i.id === id)) return;
    adding.current.add(id);
    addItem({
      id,
      product_id: String(info.product.id),
      variant_id: v.id,
      title: `🎁 Free gift: ${info.product.title}${v.size ? ` (Size: ${v.size})` : ''}`,
      price: String(v.price_override ?? info.product.price),
      image: imageOf(info.product),
      quantity,
      category: info.product.category ?? undefined,
      is_gift: true,
    });
  };

  // keep gift lines in sync with the (fresh) pricing
  useEffect(() => {
    if (!pricing || loading) return;
    if (pricing.orphanGiftLineIds.length) {
      removeGiftLines(pricing.orphanGiftLineIds);
      return;
    }
    adding.current.clear();
    for (const g of gifts) {
      const info = giftInfo[g.productId];
      if (!info) continue;
      const choices = info.variants.filter(inStock);
      const chosen = g.variantId ? choices.find((v) => String(v.id) === String(g.variantId)) : choices.length === 1 ? choices[0] : undefined;
      if (chosen) addGift(info, chosen, g.quantity);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricing, loading, gifts, giftInfo]);

  const inBag = new Set(items.map((i) => String(i.product_id ?? '')));
  const pickable = gifts
    .map((g) => ({ g, info: giftInfo[g.productId] }))
    .filter((x): x is { g: typeof x.g; info: GiftInfo } => !!x.info && !x.g.variantId && x.info.variants.filter(inStock).length > 1);

  if (!pickable.length && !hints.length) return null;

  return (
    <div className="space-y-3">
      {pickable.map(({ g, info }) => (
        <div key={g.productId} className="bg-pink-950/20 border border-pink-500/40 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-3">
            <Gift className="w-5 h-5 text-pink-400 shrink-0" />
            <div className="flex-1 text-sm">
              <p className="font-bold text-white">You&apos;ve earned a free {info.product.title}!</p>
              <p className="text-xs text-gray-400">{g.promotionName ? `${g.promotionName}. ` : ''}Choose your size:</p>
            </div>
            <button type="button" onClick={() => dismissGift(g.productId)} className="text-gray-500 hover:text-white" aria-label="No thanks">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {info.variants.filter(inStock).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => addGift(info, v, g.quantity)}
                className="px-3 py-1.5 rounded-lg border border-[#333] bg-[#1a1a1a] text-xs font-bold text-white hover:border-pink-400"
              >
                {v.size ?? 'Add'}
              </button>
            ))}
          </div>
        </div>
      ))}

      {hints.map((h, i) => {
        const suggestions = compact || !products || !h.filter
          ? []
          : products.filter((p) => p.in_stock !== false && !inBag.has(String(p.id)) && productMatches(p, h.filter)).slice(0, 4);
        return (
          <div key={i} className="bg-[#00AEEF]/5 border border-[#00AEEF]/30 rounded-xl p-4 space-y-3">
            <p className="text-sm text-[#7fd8f7] font-semibold flex items-start gap-2">
              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" /> {h.text}
            </p>
            {suggestions.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {suggestions.map((p) => (
                  <Link key={p.id} href={`/product/${p.id}`} className="bg-[#121212] border border-[#1f1f1f] hover:border-[#00AEEF] rounded-lg overflow-hidden transition">
                    <div className="h-20 bg-[#1a1a1a]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {imageOf(p) && <img src={imageOf(p)} alt={p.title} className="w-full h-full object-cover opacity-90" />}
                    </div>
                    <div className="p-2">
                      <p className="text-[11px] text-gray-200 font-semibold leading-tight line-clamp-2">{p.title}</p>
                      <p className="text-[11px] text-[#00AEEF] font-bold mt-0.5">${Number(p.price).toFixed(2)}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
