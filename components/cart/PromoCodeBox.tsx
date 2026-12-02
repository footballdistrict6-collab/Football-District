'use client';

import { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Tag, X } from 'lucide-react';
import { useCartStore } from '@/store/cart';
import type { PricingView } from '@/lib/usePricing';

/**
 * Promo code entry. The code is kept in the cart store and validated by the server
 * pricing (/api/cart/price); this box only shows the result.
 */
export default function PromoCodeBox({ pricing, loading }: { pricing: PricingView | null; loading: boolean }) {
  const promoCode = useCartStore((s) => s.promoCode);
  const setPromoCode = useCartStore((s) => s.setPromoCode);
  const [input, setInput] = useState('');

  const status = pricing?.code && promoCode && pricing.code.code === promoCode ? pricing.code : null;
  const checking = !!promoCode && (loading || !status);

  if (promoCode) {
    const ok = status?.ok;
    return (
      <div className="space-y-1.5">
        <div
          className={`rounded-xl p-3.5 flex items-center justify-between border ${
            checking ? 'border-[#333] bg-[#1a1a1a]' : ok ? 'bg-green-950/40 border-green-500' : 'bg-red-950/30 border-red-500/60'
          }`}
        >
          <div className={`flex items-center gap-2 font-bold text-xs tracking-widest ${checking ? 'text-gray-300' : ok ? 'text-green-400' : 'text-red-400'}`}>
            {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{promoCode}</span>
          </div>
          <button type="button" onClick={() => setPromoCode(null)} className="text-xs text-gray-400 hover:text-white underline font-semibold flex items-center gap-1">
            <X className="w-3 h-3" /> Remove
          </button>
        </div>
        {!checking && !ok && status?.reason && <p className="text-red-400 text-xs font-medium">{status.reason}</p>}
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (input.trim()) {
          setPromoCode(input);
          setInput('');
        }
      }}
      className="flex gap-2"
    >
      <div className="relative flex-1">
        <input
          type="text"
          placeholder="Promo code"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl py-3 pl-9 pr-3 text-xs uppercase text-white font-semibold focus:border-[#00AEEF] focus:outline-none tracking-widest"
        />
        <Tag className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-3.5" />
      </div>
      <button
        type="submit"
        disabled={!input.trim()}
        className="bg-[#222] hover:bg-[#00AEEF] disabled:opacity-50 disabled:hover:bg-[#222] text-white font-bold px-5 rounded-xl text-xs transition border border-[#333] min-w-[70px]"
      >
        Apply
      </button>
    </form>
  );
}
