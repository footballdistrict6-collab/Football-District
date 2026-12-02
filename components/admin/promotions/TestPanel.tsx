'use client';

import React, { useMemo, useState } from 'react';
import { FlaskConical, Gift, Trash2 } from 'lucide-react';
import type { EngineCartLine, EngineCustomer, EnginePromotion, PromotionInput } from '@/lib/promotions';
import { applyPromotions, formatMoney, toItemAttributes } from '@/lib/promotions';
import { useCatalog } from './catalog-context';
import { NumberInput, Segmented, SinglePicker, TextInput, Toggle, btnDanger, btnGhost, inputCls, subCardCls } from './ui';

/** Printing price used by the storefront today (app/api/checkout PRINT_SURCHARGE). */
export const PRINT_PRICE = 5;
const SHIPPING = 4;

interface TestLine {
  key: string;
  ref: string; // variant id, or "p:<productId>" for products without variants
  qty: number;
  print: boolean;
  gift?: boolean;
}

let seq = 0;

export default function TestPanel({
  draft,
  others,
}: {
  /** The promotion being edited, already validated; null while it has errors. */
  draft: PromotionInput | null;
  /** Other saved promotions (to test how they combine). */
  others: EnginePromotion[];
}) {
  const catalog = useCatalog();
  const [lines, setLines] = useState<TestLine[]>([]);
  const [customer, setCustomer] = useState<'guest' | 'member' | 'new'>('guest');
  const [ordersCount, setOrdersCount] = useState(3);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [withOthers, setWithOthers] = useState(false);
  const [when, setWhen] = useState('');

  const options = useMemo(() => {
    const withVariants = catalog.options.variants;
    const bare = catalog.products
      .filter((p) => !(catalog.variantsByProduct.get(String(p.id))?.length))
      .map((p) => ({ value: `p:${p.id}`, label: p.title, hint: p.category ?? undefined }));
    return [...withVariants, ...bare];
  }, [catalog]);

  const resolve = (ref: string) => {
    if (ref.startsWith('p:')) {
      const p = catalog.productById.get(ref.slice(2));
      return p ? { p, v: null } : null;
    }
    const v = catalog.variants.find((x) => String(x.id) === ref);
    const p = v && catalog.productById.get(String(v.product_id));
    return p && v ? { p, v } : null;
  };

  const effectiveCode = code.trim() || (draft?.trigger === 'code' ? draft.code ?? '' : '');

  const result = useMemo(() => {
    if (!draft || lines.length === 0) return null;
    const cart: EngineCartLine[] = [];
    for (const l of lines) {
      const r = resolve(l.ref);
      if (!r) continue;
      cart.push({
        lineId: l.key,
        quantity: l.qty,
        isGift: l.gift,
        attrs: toItemAttributes(r.p, r.v),
        customizations: l.print ? [{ kind: 'name_number', price: PRINT_PRICE }] : [],
      });
    }
    const cust: EngineCustomer =
      customer === 'guest'
        ? { userId: null, email: email || null, isLoggedIn: false, ordersCount: 0 }
        : { userId: 'test-user', email: email || 'test@example.com', isLoggedIn: true, ordersCount: customer === 'new' ? 0 : ordersCount };
    const self: EnginePromotion = { ...draft, id: 'draft' };
    const promos = withOthers ? [self, ...others] : [self];
    return applyPromotions(cart, cust, promos, {
      code: effectiveCode || null,
      shipping: SHIPPING,
      now: when ? new Date(when) : undefined,
      names: catalog.names,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, lines, customer, ordersCount, email, effectiveCode, withOthers, others, when, catalog]);

  const add = (ref: string | undefined, gift = false) => {
    if (!ref) return;
    setLines((ls) => [...ls, { key: `t${++seq}`, ref, qty: 1, print: false, gift }]);
  };
  const patch = (key: string, p: Partial<TestLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const lineResult = (key: string) => result?.lineDiscounts.find((d) => d.lineId === key);

  return (
    <div className={`${subCardCls} p-4 space-y-4`}>
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-[#00AEEF]" />
        <h4 className="font-bold text-sm">Test this promotion</h4>
        <span className="text-[11px] text-gray-500">Nothing is saved</span>
      </div>

      <div className="space-y-2">
        {lines.map((l) => {
          const r = resolve(l.ref);
          const d = lineResult(l.key);
          return (
            <div key={l.key} className="flex items-center gap-2 text-xs">
              <div className="flex-1 min-w-0">
                <div className="text-gray-200 truncate">
                  {l.gift && <Gift className="w-3 h-3 inline mr-1 text-pink-400" />}
                  {r ? `${r.p.title}${r.v?.size ? ` — ${r.v.size}` : ''}` : 'Unknown item'}
                </div>
                <div className="text-gray-500">
                  {r ? formatMoney(toItemAttributes(r.p, r.v).unitPrice) : ''}
                  {d && d.discount > 0 && (
                    <span className="text-green-400 font-bold">
                      {' '}· −{formatMoney(d.discount)} → {formatMoney(d.total)}
                    </span>
                  )}
                </div>
              </div>
              <label className="flex items-center gap-1 text-gray-400 cursor-pointer" title={`Name & number, +${formatMoney(PRINT_PRICE)} each`}>
                <input type="checkbox" checked={l.print} onChange={(e) => patch(l.key, { print: e.target.checked })} className="accent-[#00AEEF]" /> print
              </label>
              <input
                type="number"
                min={1}
                value={l.qty}
                onChange={(e) => patch(l.key, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                className="w-14 bg-[#1a1a1a] border border-[#333] rounded-lg px-2 py-1 text-white"
              />
              <button type="button" className={btnDanger} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove">
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          );
        })}
        <SinglePicker value={undefined} onChange={(v) => add(v)} options={options} placeholder="Add a product to the test bag…" />
      </div>

      <div className="grid grid-cols-1 gap-3">
        <Segmented
          value={customer}
          onChange={setCustomer}
          options={[
            { value: 'guest', label: 'Guest' },
            { value: 'new', label: 'New member' },
            { value: 'member', label: 'Returning member' },
          ]}
        />
        {customer === 'member' && (
          <div className="flex items-center gap-2 text-xs text-gray-400">
            Previous orders <div className="w-20"><NumberInput integer value={ordersCount} onChange={(v) => setOrdersCount(v ?? 0)} min={0} /></div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <TextInput value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={draft?.code ? `Code: ${draft.code}` : 'Promo code'} className="font-mono" />
          <TextInput value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Customer email" />
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-400">
          Pretend it is
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={`${inputCls} py-1.5 text-xs scheme-dark`} />
        </div>
        <Toggle checked={withOthers} onChange={setWithOthers} label="Combine with my other active promotions" hint="See which offer wins when several apply" />
      </div>

      {!draft ? (
        <p className="text-xs text-amber-400">Fix the issues listed above to run a test.</p>
      ) : !result ? (
        <p className="text-xs text-gray-500">Add products to see the discount.</p>
      ) : (
        <div className="space-y-3 border-t border-[#262626] pt-3">
          <div className="text-xs space-y-1">
            <Row k="Subtotal" v={formatMoney(result.subtotal)} />
            <Row k="Discount" v={result.cartDiscount ? `−${formatMoney(result.cartDiscount)}` : formatMoney(0)} accent={result.cartDiscount > 0} />
            <Row k="Shipping" v={result.shippingDiscount ? `${formatMoney(result.shipping - result.shippingDiscount)} (was ${formatMoney(result.shipping)})` : formatMoney(result.shipping)} />
            <Row k="Total" v={formatMoney(result.total)} bold />
          </div>
          {result.appliedPromos.length > 0 && (
            <ul className="text-xs space-y-1">
              {result.appliedPromos.map((p) => (
                <li key={p.id} className="text-green-400">
                  ✓ {p.id === 'draft' ? 'This promotion' : p.name}: −{formatMoney(p.discount + p.shippingDiscount)}
                </li>
              ))}
            </ul>
          )}
          {result.messages.filter((m) => m.kind !== 'success').map((m, i) => (
            <p key={i} className={`text-xs ${m.kind === 'error' ? 'text-red-400' : 'text-gray-400'}`}>{m.text}</p>
          ))}
          {result.rejectedPromos.filter((r) => r.id === 'draft' || withOthers).map((r) => (
            <p key={r.id} className="text-xs text-gray-500">✗ {r.id === 'draft' ? 'This promotion' : r.name}: {r.reason}</p>
          ))}
          {result.nearMisses.map((n, i) => (
            <p key={i} className="text-xs text-[#7fd8f7]">💡 {n.text}</p>
          ))}
          {result.gifts.map((g, i) => {
            const ref = g.variantId ?? (catalog.variantsByProduct.get(g.productId)?.[0] ? String(catalog.variantsByProduct.get(g.productId)![0].id) : `p:${g.productId}`);
            const already = lines.some((l) => l.gift && resolve(l.ref)?.p.id === g.productId);
            return already ? null : (
              <button key={i} type="button" className={`${btnGhost} flex items-center gap-1.5`} onClick={() => add(ref, true)}>
                <Gift className="w-3.5 h-3.5 text-pink-400" /> Add the free gift (as the store would)
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Row({ k, v, accent, bold }: { k: string; v: string; accent?: boolean; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'text-white font-bold text-sm pt-1' : 'text-gray-400'}`}>
      <span>{k}</span>
      <span className={accent ? 'text-green-400 font-bold' : ''}>{v}</span>
    </div>
  );
}
