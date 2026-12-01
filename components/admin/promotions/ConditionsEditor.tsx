'use client';

import React from 'react';
import { Trash2 } from 'lucide-react';
import type { ConditionDraft, LeafConditionDraft } from '@/lib/promotions';
import { ConditionSchema, summarizeCondition } from '@/lib/promotions';
import FilterEditor from './FilterEditor';
import { useCatalog } from './catalog-context';
import { AddMenu, Field, MultiPicker, NumberInput, Segmented, TextInput, btnDanger, subCardCls } from './ui';

type LeafType = LeafConditionDraft['type'];
type Of<T extends LeafType> = Extract<LeafConditionDraft, { type: T }>;

const LEAF_TYPES: { value: LeafType; label: string; hint: string; make: () => LeafConditionDraft }[] = [
  { value: 'cart_subtotal', label: 'Minimum spend', hint: 'Bag total (or of some items) at least $X', make: () => ({ type: 'cart_subtotal', min: 50 }) },
  { value: 'cart_quantity', label: 'Number of items', hint: 'At least N items (of a kind) in the bag', make: () => ({ type: 'cart_quantity', min: 2 }) },
  { value: 'contains', label: 'Bag contains', hint: 'Requires a specific item in the bag', make: () => ({ type: 'contains', filter: {}, minQuantity: 1 }) },
  { value: 'excludes', label: 'Not valid on…', hint: 'Exclude items, or block the promo when they are in the bag', make: () => ({ type: 'excludes', filter: {}, mode: 'ignore_items' }) },
  { value: 'first_order_only', label: 'First order only', hint: 'Customers who have never ordered', make: () => ({ type: 'first_order_only' }) },
  { value: 'logged_in_only', label: 'Signed-in customers', hint: 'Must be logged in', make: () => ({ type: 'logged_in_only' }) },
  { value: 'min_orders_count', label: 'Loyal customers', hint: 'Customers with N+ previous orders', make: () => ({ type: 'min_orders_count', min: 3 }) },
  { value: 'customer_in', label: 'Specific customers', hint: 'Only these email addresses', make: () => ({ type: 'customer_in', emails: [] }) },
  { value: 'schedule', label: 'Days / hours', hint: 'Weekends only, happy hour…', make: () => ({ type: 'schedule', days: [5, 6], timezone: 'Asia/Beirut' }) },
];

const leafLabel = (t: LeafType) => LEAF_TYPES.find((x) => x.value === t)?.label ?? t;

export default function ConditionsEditor({ value, onChange }: { value: ConditionDraft[]; onChange: (v: ConditionDraft[]) => void }) {
  const catalog = useCatalog();
  const update = (i: number, c: ConditionDraft) => onChange(value.map((x, j) => (j === i ? c : x)));
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i));

  return (
    <div className="space-y-3">
      {value.length === 0 && (
        <div className={`${subCardCls} p-4 text-sm text-gray-500`}>No conditions: the promotion applies to every bag (the reward still needs matching items).</div>
      )}
      {value.map((c, i) => {
        const parsed = ConditionSchema.safeParse(c);
        const summary = parsed.success ? summarizeCondition(parsed.data, catalog.names) : `Incomplete — ${parsed.error.issues[0]?.message}`;
        return (
          <div key={i} className={`${subCardCls} p-4 space-y-3`}>
            <div className="flex items-start gap-3">
              {i > 0 && <span className="shrink-0 text-[10px] font-black text-[#00AEEF] bg-[#00AEEF]/10 border border-[#00AEEF]/30 rounded px-1.5 py-0.5 mt-0.5">AND</span>}
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-white">{c.type === 'any_of' ? 'Any one of' : leafLabel(c.type)}</div>
                <div className={`text-xs mt-0.5 ${parsed.success ? 'text-gray-400' : 'text-amber-400'}`}>{summary}</div>
              </div>
              <button type="button" className={btnDanger} onClick={() => remove(i)} aria-label="Remove condition"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
            {c.type === 'any_of' ? (
              <div className="space-y-3 border-l-2 border-[#00AEEF]/30 pl-4">
                {c.conditions.map((leaf, j) => (
                  <div key={j} className="space-y-2">
                    <div className="flex items-center gap-2">
                      {j > 0 && <span className="text-[10px] font-black text-amber-400 bg-amber-400/10 border border-amber-400/30 rounded px-1.5 py-0.5">OR</span>}
                      <span className="text-xs font-bold text-gray-300">{leafLabel(leaf.type)}</span>
                      <div className="flex-1" />
                      <button
                        type="button"
                        className={btnDanger}
                        onClick={() => {
                          const rest = c.conditions.filter((_, k) => k !== j);
                          if (rest.length === 0) remove(i);
                          else update(i, { ...c, conditions: rest });
                        }}
                        aria-label="Remove option"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <LeafForm c={leaf} onChange={(l) => update(i, { ...c, conditions: c.conditions.map((x, k) => (k === j ? l : x)) })} />
                  </div>
                ))}
                {c.conditions.length < 10 && (
                  <AddMenu
                    label="Add “or” option"
                    items={LEAF_TYPES.map(({ value: v, label, hint }) => ({ value: v, label, hint }))}
                    onPick={(t) => update(i, { ...c, conditions: [...c.conditions, LEAF_TYPES.find((x) => x.value === t)!.make()] })}
                  />
                )}
              </div>
            ) : (
              <LeafForm c={c} onChange={(l) => update(i, l)} />
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <AddMenu
          label="Add condition"
          items={LEAF_TYPES.map(({ value: v, label, hint }) => ({ value: v, label, hint }))}
          onPick={(t) => onChange([...value, LEAF_TYPES.find((x) => x.value === t)!.make()])}
        />
        {!value.some((c) => c.type === 'any_of') && (
          <AddMenu
            label="Add “any of” group"
            items={LEAF_TYPES.map(({ value: v, label, hint }) => ({ value: v, label, hint }))}
            onPick={(t) => onChange([...value, { type: 'any_of', conditions: [LEAF_TYPES.find((x) => x.value === t)!.make()] }])}
          />
        )}
      </div>
    </div>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function LeafForm({ c, onChange }: { c: LeafConditionDraft; onChange: (c: LeafConditionDraft) => void }) {
  const message = (
    <Field label="Message when not met (optional)" hint="Shown to the customer when they try a code">
      <TextInput value={c.message ?? ''} onChange={(e) => onChange({ ...c, message: e.target.value || undefined })} placeholder="Default message is used if empty" />
    </Field>
  );
  switch (c.type) {
    case 'cart_subtotal':
    case 'cart_quantity':
      return <Range c={c} onChange={onChange} message={message} />;
    case 'contains':
      return (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="At least"><NumberInput integer value={c.minQuantity} onChange={(v) => onChange({ ...c, minQuantity: v })} min={1} placeholder="1" /></Field>
            <Field label="Called" hint="For messages" className="md:col-span-2"><TextInput value={c.label ?? ''} onChange={(e) => onChange({ ...c, label: e.target.value || undefined })} placeholder="a jersey" /></Field>
          </div>
          <FilterEditor value={c.filter} onChange={(filter) => onChange({ ...c, filter })} emptyText="Any item" />
          {message}
        </>
      );
    case 'excludes':
      return <Excludes c={c} onChange={onChange} message={message} />;
    case 'first_order_only':
    case 'logged_in_only':
      return message;
    case 'min_orders_count':
      return (
        <>
          <Field label="Previous orders (at least)"><div className="w-32"><NumberInput integer value={c.min} onChange={(v) => onChange({ ...c, min: v! })} min={1} /></div></Field>
          {message}
        </>
      );
    case 'customer_in':
      return (
        <>
          <Field label="Customer emails" hint="Type an email and press Enter">
            <MultiPicker value={c.emails} onChange={(emails) => onChange({ ...c, emails: emails?.map((e) => e.toLowerCase()) })} options={[]} allowCustom placeholder="fan@example.com" />
          </Field>
          {message}
        </>
      );
    case 'schedule':
      return (
        <>
          <Field label="Days" hint="Leave all off for every day">
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => {
                const on = c.days?.includes(i) ?? false;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const days = on ? (c.days ?? []).filter((x) => x !== i) : [...(c.days ?? []), i].sort();
                      onChange({ ...c, days: days.length ? days : undefined });
                    }}
                    className={`w-12 py-2 rounded-lg text-xs font-bold border ${on ? 'bg-[#00AEEF]/20 border-[#00AEEF] text-[#00AEEF]' : 'bg-[#1a1a1a] border-[#333] text-gray-400'}`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </Field>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Field label="From (optional)"><input type="time" value={c.startTime ?? ''} onChange={(e) => onChange({ ...c, startTime: e.target.value || undefined })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl px-3 py-2.5 text-sm text-white scheme-dark" /></Field>
            <Field label="Until"><input type="time" value={c.endTime ?? ''} onChange={(e) => onChange({ ...c, endTime: e.target.value || undefined })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl px-3 py-2.5 text-sm text-white scheme-dark" /></Field>
            <Field label="Time zone"><TextInput value={c.timezone ?? 'Asia/Beirut'} onChange={(e) => onChange({ ...c, timezone: e.target.value })} /></Field>
          </div>
          {message}
        </>
      );
  }
}

function Range({ c, onChange, message }: { c: Of<'cart_subtotal'> | Of<'cart_quantity'>; onChange: (c: LeafConditionDraft) => void; message: React.ReactNode }) {
  const money = c.type === 'cart_subtotal';
  const [scoped, setScoped] = React.useState(c.filter != null);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Field label="Minimum"><NumberInput integer={!money} prefix={money ? '$' : undefined} value={c.min} onChange={(min) => onChange({ ...c, min })} min={money ? 0 : 1} /></Field>
        <Field label="Maximum (optional)"><NumberInput integer={!money} prefix={money ? '$' : undefined} value={c.max} onChange={(max) => onChange({ ...c, max })} min={money ? 0 : 1} /></Field>
      </div>
      <Field label="Count">
        <Segmented
          value={scoped ? 'some' : 'all'}
          onChange={(v) => {
            setScoped(v === 'some');
            onChange(v === 'some' ? { ...c, filter: c.filter ?? {} } : { ...c, filter: undefined, label: undefined });
          }}
          options={[
            { value: 'all', label: 'The whole bag' },
            { value: 'some', label: 'Only some items' },
          ]}
        />
      </Field>
      {scoped && (
        <>
          <FilterEditor value={c.filter} onChange={(filter) => onChange({ ...c, filter })} emptyText="Any item" />
          <Field label="Called" hint="For messages, e.g. “Spend $20 more on kits”"><TextInput value={c.label ?? ''} onChange={(e) => onChange({ ...c, label: e.target.value || undefined })} placeholder="kits" /></Field>
        </>
      )}
      {message}
    </>
  );
}

function Excludes({ c, onChange, message }: { c: Of<'excludes'>; onChange: (c: LeafConditionDraft) => void; message: React.ReactNode }) {
  return (
    <>
      <Field label="When such items are in the bag">
        <Segmented
          value={c.mode ?? 'ignore_items'}
          onChange={(mode) => onChange({ ...c, mode })}
          options={[
            { value: 'ignore_items', label: 'Skip them (no discount on them)' },
            { value: 'block_cart', label: 'Promotion does not apply at all' },
          ]}
        />
      </Field>
      <FilterEditor value={c.filter} onChange={(filter) => onChange({ ...c, filter })} emptyText="Pick which items" />
      <Field label="Called" hint="For messages"><TextInput value={c.label ?? ''} onChange={(e) => onChange({ ...c, label: e.target.value || undefined })} placeholder="new-season kits" /></Field>
      {message}
    </>
  );
}
