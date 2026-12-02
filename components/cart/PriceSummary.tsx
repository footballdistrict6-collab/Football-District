'use client';

import { Lightbulb, Loader2 } from 'lucide-react';
import type { PricingView } from '@/lib/usePricing';

const money = (n: number) => `$${n.toFixed(2)}`;

/** Subtotal / offers / shipping / total, from the server pricing. */
export default function PriceSummary({
  pricing,
  loading,
  error,
  fallbackSubtotal,
  totalLabel = 'Total',
}: {
  pricing: PricingView | null;
  loading: boolean;
  error: string | null;
  fallbackSubtotal: number;
  totalLabel?: string;
}) {
  const subtotal = pricing?.subtotal ?? fallbackSubtotal;
  const shipping = pricing?.shipping ?? 4;
  const shippingDiscount = pricing?.shippingDiscount ?? 0;
  const total = pricing?.total ?? subtotal + shipping;

  return (
    <div className="space-y-2 text-sm">
      <div className="flex justify-between text-gray-400">
        <span>Subtotal</span>
        <span>{money(subtotal)}</span>
      </div>

      {pricing?.applied
        .filter((a) => a.discount > 0)
        .map((a) => (
          <div key={a.name + (a.code ?? '')} className="flex justify-between text-green-400 font-bold">
            <span className="truncate pr-3">
              {a.name}
              {a.code && <span className="ml-1.5 font-mono text-[11px] opacity-80">{a.code}</span>}
            </span>
            <span>−{money(a.discount)}</span>
          </div>
        ))}

      <div className="flex justify-between text-gray-400">
        <span>Shipping (Lebanon)</span>
        {shippingDiscount > 0 ? (
          <span className="font-semibold">
            <span className="line-through text-gray-600 mr-2">{money(shipping)}</span>
            <span className="text-green-400">{shipping - shippingDiscount <= 0 ? 'FREE' : money(shipping - shippingDiscount)}</span>
          </span>
        ) : (
          <span className="font-semibold text-white">{money(shipping)}</span>
        )}
      </div>

      <div className="flex justify-between items-center border-t border-[#222] pt-3 text-lg font-black text-white">
        <span>{totalLabel}</span>
        <span className="text-2xl text-[#00AEEF] flex items-center gap-2">
          {loading && <Loader2 className="w-4 h-4 animate-spin text-gray-500" />}
          {money(total)}
        </span>
      </div>

      {error && <p className="text-amber-400 text-xs">{error}</p>}

      {pricing?.nearMisses.map((n, i) => (
        <p key={i} className="text-xs text-[#7fd8f7] flex items-start gap-1.5 pt-1">
          <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-px" /> {n.text}
        </p>
      ))}
    </div>
  );
}
