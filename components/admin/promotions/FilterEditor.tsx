'use client';

import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ItemFilter } from '@/lib/promotions';
import { countMatches, describeFilter } from '@/lib/promotions';
import { useCatalog, type Catalog } from './catalog-context';
import { AddMenu, MultiPicker, NumberInput, Segmented, btnDanger } from './ui';

type ListKey = Exclude<keyof ItemFilter, 'minPrice' | 'maxPrice' | 'onSale'>;
type CriterionKey = ListKey | 'price' | 'onSale';

interface Criterion {
  key: CriterionKey;
  label: string;
  hint: string;
  options?: (c: Catalog) => Catalog['options'][keyof Catalog['options']];
  custom?: boolean;
  exclude?: boolean;
}

const CRITERIA: Criterion[] = [
  { key: 'categories', label: 'Category', hint: 'Kits, Boots, Equipment…', options: (c) => c.options.categories, custom: true },
  { key: 'clubIds', label: 'Club / team', hint: 'Real Madrid, Barcelona…', options: (c) => c.options.clubs },
  { key: 'leagues', label: 'League', hint: 'Premier League, La Liga…', options: (c) => c.options.leagues, custom: true },
  { key: 'kitTypes', label: 'Kit type', hint: 'Home, away, third, goalkeeper…', options: (c) => c.options.kitTypes },
  { key: 'brands', label: 'Brand', hint: 'Nike, Adidas, Puma…', options: (c) => c.options.brands, custom: true },
  { key: 'seasons', label: 'Season', hint: '24/25, 25/26…', options: (c) => c.options.seasons, custom: true },
  { key: 'collections', label: 'Collection', hint: 'World Cup 2026…', options: (c) => c.options.collections, custom: true },
  { key: 'tags', label: 'Tag', hint: 'shorts, socks, new-season…', options: (c) => c.options.tags, custom: true },
  { key: 'sizes', label: 'Size', hint: 'XS, XXL, 42…', options: (c) => c.options.sizes, custom: true },
  { key: 'colors', label: 'Colour', hint: 'Per-variant colour', options: (c) => c.options.colors, custom: true },
  { key: 'genders', label: 'Gender', hint: 'Men, women, unisex', options: (c) => c.options.genders },
  { key: 'ageGroups', label: 'Age group', hint: 'Adult or kids', options: (c) => c.options.ageGroups },
  { key: 'productIds', label: 'Specific products', hint: 'Pick products by name', options: (c) => c.options.products },
  { key: 'variantIds', label: 'Specific sizes of a product', hint: 'Pick exact variants', options: (c) => c.options.variants },
  { key: 'price', label: 'Price range', hint: 'Item price between…', },
  { key: 'onSale', label: 'On sale', hint: 'Has a “was” price higher than the price' },
  { key: 'excludeProductIds', label: 'Except products', hint: 'Never match these products', options: (c) => c.options.products, exclude: true },
  { key: 'excludeVariantIds', label: 'Except variants', hint: 'Never match these sizes', options: (c) => c.options.variants, exclude: true },
  { key: 'excludeTags', label: 'Except tag', hint: 'Never match items with these tags', options: (c) => c.options.tags, custom: true, exclude: true },
];

const keysIn = (f: ItemFilter | undefined): CriterionKey[] => {
  if (!f) return [];
  const ks: CriterionKey[] = [];
  for (const c of CRITERIA) {
    if (c.key === 'price') {
      if (f.minPrice != null || f.maxPrice != null) ks.push('price');
    } else if (c.key === 'onSale') {
      if (f.onSale != null) ks.push('onSale');
    } else if (f[c.key] != null) ks.push(c.key);
  }
  return ks;
};

const clean = (f: ItemFilter): ItemFilter => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v == null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as ItemFilter;
};

export default function FilterEditor({
  value,
  onChange,
  emptyText = 'Every item in the store',
  compact = false,
}: {
  value: ItemFilter | undefined;
  onChange: (f: ItemFilter) => void;
  emptyText?: string;
  compact?: boolean;
}) {
  const catalog = useCatalog();
  const filter = useMemo(() => value ?? {}, [value]);
  const [shown, setShown] = useState<CriterionKey[]>(() => keysIn(value));
  const visible = useMemo(() => {
    const present = keysIn(filter);
    return [...shown, ...present.filter((k) => !shown.includes(k))];
  }, [shown, filter]);

  const set = (patch: Partial<ItemFilter>) => onChange(clean({ ...filter, ...patch }));
  const remove = (key: CriterionKey) => {
    setShown((s) => s.filter((k) => k !== key));
    if (key === 'price') set({ minPrice: undefined, maxPrice: undefined });
    else set({ [key]: undefined } as Partial<ItemFilter>);
  };

  const counts = useMemo(() => countMatches(filter, catalog.products, catalog.variantsByProduct), [filter, catalog]);
  const isEmpty = keysIn(filter).length === 0;

  return (
    <div className="space-y-2">
      {visible.map((key) => {
        const c = CRITERIA.find((x) => x.key === key)!;
        return (
          <div key={key} className="flex items-start gap-2">
            <div className={`w-36 shrink-0 pt-2.5 text-xs font-bold ${c.exclude ? 'text-amber-400' : 'text-gray-400'}`}>{c.label}</div>
            <div className="flex-1 min-w-0">
              {key === 'price' ? (
                <div className="grid grid-cols-2 gap-2">
                  <NumberInput value={filter.minPrice} onChange={(v) => set({ minPrice: v })} prefix="$" placeholder="min" min={0} />
                  <NumberInput value={filter.maxPrice} onChange={(v) => set({ maxPrice: v })} prefix="$" placeholder="max" min={0} />
                </div>
              ) : key === 'onSale' ? (
                <Segmented
                  value={filter.onSale === false ? 'no' : 'yes'}
                  onChange={(v) => set({ onSale: v === 'yes' })}
                  options={[
                    { value: 'yes', label: 'Only sale items' },
                    { value: 'no', label: 'Only full-price items' },
                  ]}
                />
              ) : (
                <MultiPicker
                  value={filter[key] as string[] | undefined}
                  onChange={(v) => set({ [key]: v } as Partial<ItemFilter>)}
                  options={c.options!(catalog)}
                  allowCustom={c.custom}
                  placeholder={c.hint}
                />
              )}
            </div>
            <button type="button" onClick={() => remove(key)} className={`${btnDanger} mt-2`} aria-label={`Remove ${c.label}`}>
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <AddMenu
          label={visible.length ? 'Narrow down' : 'Choose items'}
          items={CRITERIA.map((c) => ({ value: c.key, label: c.label, hint: c.hint, disabled: visible.includes(c.key) }))}
          onPick={(k) => setShown((s) => (s.includes(k) ? s : [...s, k]))}
        />
        {!compact && (
          <span className="text-[11px] text-gray-500">
            {isEmpty ? emptyText : <span className="text-gray-300">{describeFilter(filter, catalog.names)}</span>}
            {' · '}
            <span className={counts.products === 0 ? 'text-amber-400 font-bold' : ''}>
              {counts.products} product{counts.products === 1 ? '' : 's'}
              {counts.variants ? ` / ${counts.variants} sizes` : ''} match
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
