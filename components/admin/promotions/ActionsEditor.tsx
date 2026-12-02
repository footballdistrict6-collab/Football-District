'use client';

import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ActionDraft, ActionType, CustomizationMode, ItemFilter, Reward } from '@/lib/promotions';
import { ActionSchema, summarizeAction } from '@/lib/promotions';
import FilterEditor from './FilterEditor';
import { useCatalog } from './catalog-context';
import { AddMenu, Field, NumberInput, Segmented, SinglePicker, TextInput, Toggle, btnDanger, btnGhost, subCardCls } from './ui';

type Of<T extends ActionType> = Extract<ActionDraft, { type: T }>;

export const ACTION_TYPES: { value: ActionType; label: string; hint: string; make: () => ActionDraft }[] = [
  { value: 'percentage_off', label: 'Percentage off', hint: '20% off selected items', make: () => ({ type: 'percentage_off', percent: 10, target: {} }) },
  { value: 'fixed_off', label: 'Amount off', hint: '$10 off the order or each item', make: () => ({ type: 'fixed_off', amount: 10, scope: 'cart', target: {} }) },
  { value: 'fixed_price', label: 'Fixed price', hint: 'Selected items cost $X each', make: () => ({ type: 'fixed_price', price: 19.99, target: {} }) },
  {
    value: 'buy_x_get_y',
    label: 'Buy X get Y',
    hint: 'B1G1, B2G1, buy a jersey get socks…',
    make: () => ({ type: 'buy_x_get_y', buy: { filter: {}, quantity: 1 }, get: { filter: {}, quantity: 1 }, reward: { type: 'free' }, select: 'cheapest', repeat: true }),
  },
  {
    value: 'bundle_price',
    label: 'Bundle price',
    hint: 'Jersey + shorts + socks for $60',
    make: () => ({ type: 'bundle_price', slots: [{ filter: {}, quantity: 1 }, { filter: {}, quantity: 1 }], price: 50, sameTeam: false, select: 'most_expensive', repeat: true }),
  },
  {
    value: 'tiered',
    label: 'Tiered discount',
    hint: 'Buy 2 get 10%, buy 3 get 15%…',
    make: () => ({ type: 'tiered', basis: 'quantity', target: {}, tiers: [{ min: 2, reward: { type: 'percent_off', percent: 10 } }, { min: 3, reward: { type: 'percent_off', percent: 15 } }] }),
  },
  {
    value: 'team_bundle',
    label: 'Team / bulk order',
    hint: '10+ of the same jersey: 15% off each',
    make: () => ({ type: 'team_bundle', target: {}, minQuantity: 10, groupBy: 'product', reward: { type: 'percent_off', percent: 15 } }),
  },
  { value: 'free_gift', label: 'Free gift', hint: 'Add a free product to the order', make: () => ({ type: 'free_gift', productId: '', quantity: 1 }) },
  { value: 'free_shipping', label: 'Free shipping', hint: 'Delivery is free', make: () => ({ type: 'free_shipping' }) },
  { value: 'free_customization', label: 'Free printing', hint: 'Free name & number / patches', make: () => ({ type: 'free_customization', target: {}, kinds: ['name_number'] }) },
];

const label = (t: ActionType) => ACTION_TYPES.find((x) => x.value === t)?.label ?? t;

export default function ActionsEditor({ value, onChange }: { value: ActionDraft[]; onChange: (v: ActionDraft[]) => void }) {
  const catalog = useCatalog();
  const update = (i: number, a: ActionDraft) => onChange(value.map((x, j) => (j === i ? a : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-4">
      {value.length === 0 && (
        <div className={`${subCardCls} p-6 text-center text-sm text-gray-500`}>No reward yet. Add what the customer gets.</div>
      )}
      {value.map((a, i) => {
        const parsed = ActionSchema.safeParse(a);
        return (
          <div key={i} className={`${subCardCls} p-4 space-y-4`}>
            <div className="flex items-start gap-3">
              <span className="shrink-0 w-6 h-6 rounded-full bg-[#00AEEF]/20 text-[#00AEEF] text-xs font-black flex items-center justify-center">{i + 1}</span>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-white">{label(a.type)}</div>
                <div className={`text-xs mt-0.5 ${parsed.success ? 'text-gray-400' : 'text-amber-400'}`}>
                  {parsed.success ? summarizeAction(parsed.data, catalog.names) : 'Incomplete — ' + parsed.error.issues[0]?.message}
                </div>
              </div>
              <div className="flex gap-1">
                {i > 0 && <button type="button" className={btnDanger} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="w-3.5 h-3.5" /></button>}
                {i < value.length - 1 && <button type="button" className={btnDanger} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="w-3.5 h-3.5" /></button>}
                <button type="button" className={btnDanger} onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove reward"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            <ActionForm action={a} onChange={(x) => update(i, x)} />
          </div>
        );
      })}
      <AddMenu label="Add reward" items={ACTION_TYPES.map(({ value: v, label: l, hint }) => ({ value: v, label: l, hint }))} onPick={(t) => onChange([...value, ACTION_TYPES.find((x) => x.value === t)!.make()])} />
    </div>
  );
}

function ActionForm({ action: a, onChange }: { action: ActionDraft; onChange: (a: ActionDraft) => void }) {
  switch (a.type) {
    case 'percentage_off':
      return (
        <>
          <Row>
            <Field label="Discount"><NumberInput value={a.percent} onChange={(v) => onChange({ ...a, percent: v! })} suffix="%" min={0} max={100} /></Field>
          </Row>
          <Target value={a.target} onChange={(target) => onChange({ ...a, target })} />
          <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
        </>
      );
    case 'fixed_off':
      return (
        <>
          <Row>
            <Field label="Amount off"><NumberInput value={a.amount} onChange={(v) => onChange({ ...a, amount: v! })} prefix="$" min={0} /></Field>
            <Field label="Applies" className="md:col-span-2">
              <Segmented
                value={a.scope ?? 'cart'}
                onChange={(scope) => onChange({ ...a, scope })}
                options={[
                  { value: 'cart', label: 'Once, split over the items' },
                  { value: 'per_item', label: 'Off each item' },
                ]}
              />
            </Field>
          </Row>
          <Target value={a.target} onChange={(target) => onChange({ ...a, target })} />
          <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
        </>
      );
    case 'fixed_price':
      return (
        <>
          <Row>
            <Field label="Each item costs"><NumberInput value={a.price} onChange={(v) => onChange({ ...a, price: v! })} prefix="$" min={0} /></Field>
          </Row>
          <Target value={a.target} onChange={(target) => onChange({ ...a, target })} />
          <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
        </>
      );
    case 'buy_x_get_y':
      return <BuyXGetY a={a} onChange={onChange} />;
    case 'bundle_price':
      return <Bundle a={a} onChange={onChange} />;
    case 'tiered':
      return <Tiered a={a} onChange={onChange} />;
    case 'team_bundle':
      return (
        <>
          <Row>
            <Field label="Minimum quantity" hint="Per group"><NumberInput integer value={a.minQuantity} onChange={(v) => onChange({ ...a, minQuantity: v! })} min={2} /></Field>
            <Field label="Count items" className="md:col-span-2">
              <Segmented
                value={a.groupBy ?? 'product'}
                onChange={(groupBy) => onChange({ ...a, groupBy })}
                options={[
                  { value: 'product', label: 'Same design' },
                  { value: 'club', label: 'Same team' },
                  { value: 'none', label: 'All together' },
                ]}
              />
            </Field>
          </Row>
          <RewardEditor value={a.reward} kinds={['percent_off', 'amount_off', 'fixed_price']} onChange={(reward) => onChange({ ...a, reward: reward as Of<'team_bundle'>['reward'] })} suffix="each" />
          <Target value={a.target} onChange={(target) => onChange({ ...a, target })} />
          <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
        </>
      );
    case 'free_gift':
      return <Gift a={a} onChange={onChange} />;
    case 'free_shipping':
      return (
        <Row>
          <Field label="Up to (optional)" hint="Leave empty to make delivery completely free">
            <NumberInput value={a.maxAmount} onChange={(maxAmount) => onChange({ ...a, maxAmount })} prefix="$" min={0} />
          </Field>
        </Row>
      );
    case 'free_customization':
      return (
        <>
          <Field label="What is free">
            <Segmented
              value={(a.kinds ?? ['name_number', 'patch']).length === 2 ? 'both' : (a.kinds ?? [])[0] ?? 'name_number'}
              onChange={(v) => onChange({ ...a, kinds: v === 'both' ? ['name_number', 'patch'] : [v as 'name_number' | 'patch'] })}
              options={[
                { value: 'name_number', label: 'Name & number' },
                { value: 'patch', label: 'Patches' },
                { value: 'both', label: 'Both' },
              ]}
            />
          </Field>
          <Target value={a.target} onChange={(target) => onChange({ ...a, target })} title="On which items" />
        </>
      );
  }
}

// ------------------------------------------------------------------------------------------------ pieces

function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 md:grid-cols-3 gap-3">{children}</div>;
}

function Target({ value, onChange, title = 'Which items' }: { value: ItemFilter | undefined; onChange: (f: ItemFilter) => void; title?: string }) {
  return (
    <div>
      <div className="text-xs font-bold text-gray-300 mb-1.5">{title}</div>
      <FilterEditor value={value} onChange={onChange} />
    </div>
  );
}

function Customization({ value, onChange }: { value: CustomizationMode | undefined; onChange: (m: CustomizationMode) => void }) {
  return (
    <Field label="Name & number printing on these items">
      <Segmented
        value={value ?? 'exclude'}
        onChange={onChange}
        options={[
          { value: 'exclude', label: 'Charged in full', hint: 'Discount the item only' },
          { value: 'include', label: 'Discounted too', hint: 'The discount also applies to printing' },
          { value: 'free', label: 'Free', hint: 'Discount the item and make printing free' },
        ]}
      />
    </Field>
  );
}

const REWARD_LABEL: Record<Reward['type'], string> = { free: 'Free', percent_off: '% off', amount_off: '$ off', fixed_price: 'Fixed price' };

function RewardEditor({
  value,
  onChange,
  kinds = ['free', 'percent_off', 'amount_off', 'fixed_price'],
  suffix,
}: {
  value: Reward;
  onChange: (r: Reward) => void;
  kinds?: Reward['type'][];
  suffix?: string;
}) {
  const switchTo = (t: Reward['type']): Reward =>
    t === 'free' ? { type: 'free' } : t === 'percent_off' ? { type: 'percent_off', percent: 50 } : t === 'amount_off' ? { type: 'amount_off', amount: 5 } : { type: 'fixed_price', price: 9.99 };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Reward">
        <Segmented value={value.type} onChange={(t) => onChange(switchTo(t))} options={kinds.map((k) => ({ value: k, label: REWARD_LABEL[k] }))} />
      </Field>
      {value.type === 'percent_off' && (
        <div className="w-32"><NumberInput value={value.percent} onChange={(v) => onChange({ ...value, percent: v! })} suffix="%" min={0} max={100} /></div>
      )}
      {value.type === 'amount_off' && (
        <div className="w-32"><NumberInput value={value.amount} onChange={(v) => onChange({ ...value, amount: v! })} prefix="$" min={0} /></div>
      )}
      {value.type === 'fixed_price' && (
        <div className="w-32"><NumberInput value={value.price} onChange={(v) => onChange({ ...value, price: v! })} prefix="$" min={0} /></div>
      )}
      {suffix && value.type !== 'free' && <span className="text-xs text-gray-500 pb-3">{suffix}</span>}
    </div>
  );
}

function Repeat({
  repeat,
  maxRepetitions,
  onChange,
}: {
  repeat: boolean | undefined;
  maxRepetitions: number | undefined;
  onChange: (p: { repeat: boolean; maxRepetitions: number | undefined }) => void;
}) {
  const on = repeat ?? true;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Toggle checked={on} onChange={(v) => onChange({ repeat: v, maxRepetitions: v ? maxRepetitions : undefined })} label="Repeat" hint="Apply again for every complete set in the bag" />
      {on && (
        <div className="flex items-center gap-2 text-xs text-gray-400">
          up to
          <div className="w-24"><NumberInput integer value={maxRepetitions} onChange={(v) => onChange({ repeat: true, maxRepetitions: v })} placeholder="∞" min={1} /></div>
          times
        </div>
      )}
    </div>
  );
}

const sameFilter = (a: ItemFilter | undefined, b: ItemFilter | undefined) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

function BuyXGetY({ a, onChange }: { a: Of<'buy_x_get_y'>; onChange: (a: ActionDraft) => void }) {
  const same = sameFilter(a.buy.filter, a.get.filter);
  const [linked, setLinked] = React.useState(same);
  const setBuyFilter = (filter: ItemFilter) => onChange({ ...a, buy: { ...a.buy, filter }, get: linked ? { ...a.get, filter } : a.get });
  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3 border border-[#262626] rounded-xl p-3">
          <div className="text-xs font-black uppercase tracking-wider text-gray-500">Customer buys</div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Quantity"><NumberInput integer value={a.buy.quantity} onChange={(v) => onChange({ ...a, buy: { ...a.buy, quantity: v! } })} min={1} /></Field>
            <Field label="Called" hint="For messages"><TextInput value={a.buy.label ?? ''} placeholder="a jersey" onChange={(e) => onChange({ ...a, buy: { ...a.buy, label: e.target.value || undefined } })} /></Field>
          </div>
          <FilterEditor value={a.buy.filter} onChange={setBuyFilter} />
        </div>
        <div className="space-y-3 border border-[#262626] rounded-xl p-3">
          <div className="text-xs font-black uppercase tracking-wider text-gray-500">Customer gets</div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Quantity"><NumberInput integer value={a.get.quantity} onChange={(v) => onChange({ ...a, get: { ...a.get, quantity: v! } })} min={1} /></Field>
            <Field label="Called" hint="For messages"><TextInput value={a.get.label ?? ''} placeholder="pair of socks" onChange={(e) => onChange({ ...a, get: { ...a.get, label: e.target.value || undefined } })} /></Field>
          </div>
          <Toggle
            checked={linked}
            onChange={(v) => {
              setLinked(v);
              if (v) onChange({ ...a, get: { ...a.get, filter: a.buy.filter } });
            }}
            label="From the same items"
            hint="e.g. any 2 kits, the cheapest is free"
          />
          {!linked && <FilterEditor value={a.get.filter} onChange={(filter) => onChange({ ...a, get: { ...a.get, filter } })} />}
        </div>
      </div>
      <RewardEditor value={a.reward} onChange={(reward) => onChange({ ...a, reward })} />
      <Field label="Which items get the reward">
        <Segmented
          value={a.select ?? 'cheapest'}
          onChange={(select) => onChange({ ...a, select })}
          options={[
            { value: 'cheapest', label: 'The cheapest' },
            { value: 'most_expensive', label: 'The most expensive' },
          ]}
        />
      </Field>
      <Repeat repeat={a.repeat} maxRepetitions={a.maxRepetitions} onChange={(p) => onChange({ ...a, ...p })} />
      <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
    </>
  );
}

function Bundle({ a, onChange }: { a: Of<'bundle_price'>; onChange: (a: ActionDraft) => void }) {
  const setSlot = (i: number, patch: Partial<Of<'bundle_price'>['slots'][number]>) =>
    onChange({ ...a, slots: a.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <>
      <div className="space-y-3">
        {a.slots.map((s, i) => (
          <div key={i} className="border border-[#262626] rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-gray-500">Item {i + 1}</span>
              <div className="flex-1" />
              {a.slots.length > 1 && (
                <button type="button" className={btnDanger} onClick={() => onChange({ ...a, slots: a.slots.filter((_, j) => j !== i) })} aria-label="Remove item">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantity"><NumberInput integer value={s.quantity} onChange={(v) => setSlot(i, { quantity: v })} min={1} placeholder="1" /></Field>
              <Field label="Called" hint="Shown in “add socks to complete the bundle”"><TextInput value={s.label ?? ''} placeholder="socks" onChange={(e) => setSlot(i, { label: e.target.value || undefined })} /></Field>
            </div>
            <FilterEditor value={s.filter} onChange={(filter) => setSlot(i, { filter })} />
          </div>
        ))}
        {a.slots.length < 8 && (
          <button type="button" className={`${btnGhost} flex items-center gap-1.5`} onClick={() => onChange({ ...a, slots: [...a.slots, { filter: {}, quantity: 1 }] })}>
            <Plus className="w-3.5 h-3.5" /> Add item to the bundle
          </button>
        )}
      </div>
      <Row>
        <Field label="Bundle price"><NumberInput value={a.price} onChange={(v) => onChange({ ...a, price: v! })} prefix="$" min={0} /></Field>
        <Field label="When there's a choice, put in the bundle" className="md:col-span-2">
          <Segmented
            value={a.select ?? 'most_expensive'}
            onChange={(select) => onChange({ ...a, select })}
            options={[
              { value: 'most_expensive', label: 'The most expensive items' },
              { value: 'cheapest', label: 'The cheapest items' },
            ]}
          />
        </Field>
      </Row>
      <Toggle checked={a.sameTeam ?? false} onChange={(sameTeam) => onChange({ ...a, sameTeam })} label="Same team only" hint="All items of one bundle must belong to the same club (set clubs in Product Tagger)" />
      <Repeat repeat={a.repeat} maxRepetitions={a.maxRepetitions} onChange={(p) => onChange({ ...a, ...p })} />
      <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
    </>
  );
}

function Tiered({ a, onChange }: { a: Of<'tiered'>; onChange: (a: ActionDraft) => void }) {
  type Tier = Of<'tiered'>['tiers'][number];
  const setTier = (i: number, t: Tier) => onChange({ ...a, tiers: a.tiers.map((x, j) => (j === i ? t : x)) });
  const q = a.basis === 'quantity';
  return (
    <>
      <Field label="Tiers based on">
        <Segmented
          value={a.basis}
          onChange={(basis) => onChange({ ...a, basis })}
          options={[
            { value: 'quantity', label: 'Number of items' },
            { value: 'subtotal', label: 'Amount spent' },
          ]}
        />
      </Field>
      <div className="space-y-2">
        {a.tiers.map((t, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
            <span className="w-14 text-xs font-bold text-gray-500">Tier {i + 1}</span>
            {q ? 'Buy' : 'Spend'}
            <div className="w-28"><NumberInput integer={q} value={t.min} prefix={q ? undefined : '$'} onChange={(v) => setTier(i, { ...t, min: v! })} min={0} /></div>
            {q ? 'or more →' : 'or more →'}
            <RewardEditor value={t.reward} kinds={['percent_off', 'amount_off']} onChange={(r) => setTier(i, { ...t, reward: r as Tier['reward'] })} />
            {a.tiers.length > 1 && (
              <button type="button" className={btnDanger} onClick={() => onChange({ ...a, tiers: a.tiers.filter((_, j) => j !== i) })} aria-label="Remove tier">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
        {a.tiers.length < 10 && (
          <button
            type="button"
            className={`${btnGhost} flex items-center gap-1.5`}
            onClick={() => {
              const last = a.tiers[a.tiers.length - 1];
              onChange({ ...a, tiers: [...a.tiers, { min: (last?.min ?? 0) + (q ? 1 : 50), reward: last?.reward ?? { type: 'percent_off', percent: 10 } }] });
            }}
          >
            <Plus className="w-3.5 h-3.5" /> Add tier
          </button>
        )}
        <p className="text-[11px] text-gray-500">The highest tier reached applies. Amount-off tiers are split across the items.</p>
      </div>
      <Target value={a.target} onChange={(target) => onChange({ ...a, target })} title="Which items count and get the discount" />
      <Customization value={a.customization} onChange={(customization) => onChange({ ...a, customization })} />
    </>
  );
}

function Gift({ a, onChange }: { a: Of<'free_gift'>; onChange: (a: ActionDraft) => void }) {
  const catalog = useCatalog();
  const variants = (catalog.variantsByProduct.get(a.productId) ?? []).map((v) => ({
    value: String(v.id),
    label: v.size ?? String(v.id),
    hint: `stock ${v.stock_quantity ?? 0}`,
  }));
  return (
    <>
      <Row>
        <Field label="Gift product" className="md:col-span-2">
          <SinglePicker value={a.productId || undefined} onChange={(productId) => onChange({ ...a, productId: productId ?? '', variantId: undefined })} options={catalog.options.products} placeholder="Search products…" />
        </Field>
        <Field label="Quantity"><NumberInput integer value={a.quantity} onChange={(v) => onChange({ ...a, quantity: v })} min={1} placeholder="1" /></Field>
      </Row>
      <Row>
        <Field label="Size (optional)" hint="Empty: the customer picks the size">
          <SinglePicker value={a.variantId} onChange={(variantId) => onChange({ ...a, variantId })} options={variants} placeholder={a.productId ? 'Any size' : 'Pick a product first'} />
        </Field>
        <Field label="Called" hint="Shown to the customer" className="md:col-span-2">
          <TextInput value={a.label ?? ''} placeholder="free scarf" onChange={(e) => onChange({ ...a, label: e.target.value || undefined })} />
        </Field>
      </Row>
      <p className="text-[11px] text-gray-500">The store adds the gift to the bag automatically when the promotion applies, and removes it when it no longer does.</p>
    </>
  );
}
