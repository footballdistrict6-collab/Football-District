'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { productIdFromCartItem } from '@/lib/analytics';
import type { CartItem } from '@/store/cart';
import type { PricingView } from '@/lib/promotions/checkout';

export type { PricingView };

/** Body lines for /api/cart/price and /api/checkout. */
export const toApiLines = (items: CartItem[]) =>
  items.map((i) => ({
    lineId: i.id,
    productId: productIdFromCartItem(i),
    variantId: i.variant_id,
    quantity: Number(i.quantity) || 1,
    title: i.title,
    isGift: i.is_gift === true,
  }));

export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

/**
 * Server pricing for the bag (all promotions + the entered code). Re-fetches,
 * debounced, whenever the bag, code or phone changes. `pricing` keeps the last good
 * result while a new one loads.
 */
export function usePricing(items: CartItem[], code: string | null, phone?: string) {
  const [state, setState] = useState<{ key: string; pricing: PricingView | null; error: string | null }>({
    key: '',
    pricing: null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);

  const lines = toApiLines(items);
  const key = JSON.stringify({ lines, code, phone: phone?.replace(/\D/g, '') ?? '', nonce });

  useEffect(() => {
    if (items.length === 0) return;
    const mine = ++seq.current;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      let next: { pricing?: PricingView; error: string | null };
      try {
        const res = await fetch('/api/cart/price', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body: JSON.stringify({ lines, code, phone }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        next = res.ok ? { pricing: data as PricingView, error: null } : { error: String(data.error || 'Could not update prices') };
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        next = { error: 'Network error, prices may be out of date' };
      }
      if (mine !== seq.current) return;
      setState((s) => ({ key, pricing: next.pricing ?? s.pricing, error: next.error }));
    }, 250);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const empty = items.length === 0;
  return {
    pricing: empty ? null : state.pricing,
    /** True while the shown pricing is not for the current bag yet. */
    loading: !empty && state.key !== key,
    error: empty ? null : state.error,
    refresh,
  };
}
