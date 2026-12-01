'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Copy, Edit3, Layers, Plus, Power, PowerOff, RefreshCw, Search, Tag, Trash2, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { CatalogClub, CatalogProduct, CatalogVariant, EnginePromotion, PromotionDraft, PromotionInput, PromotionRecord } from '@/lib/promotions';
import { SCHEMA_VERSION, formatMoney, parsePromotionRow, summarizePromotion } from '@/lib/promotions';
import PromotionBuilder from './PromotionBuilder';
import ProductTagger from './ProductTagger';
import { CatalogProvider, useBuiltCatalog } from './catalog-context';
import { Segmented, btnPrimary, cardCls } from './ui';

interface Row {
  raw: Record<string, unknown>;
  id: string;
  promotion: PromotionRecord | null; // null when the stored rules no longer validate
  error?: string;
  uses: number;
  totalDiscount: number;
}

type Status = 'live' | 'scheduled' | 'expired' | 'paused' | 'used_up' | 'invalid';

const STATUS_STYLE: Record<Status, { label: string; cls: string }> = {
  live: { label: 'Live', cls: 'bg-green-950/40 text-green-400 border-green-500/30' },
  scheduled: { label: 'Scheduled', cls: 'bg-blue-950/40 text-blue-300 border-blue-500/30' },
  expired: { label: 'Expired', cls: 'bg-[#1a1a1a] text-gray-500 border-[#333]' },
  paused: { label: 'Paused', cls: 'bg-red-950/40 text-red-400 border-red-500/30' },
  used_up: { label: 'Used up', cls: 'bg-amber-950/40 text-amber-400 border-amber-500/30' },
  invalid: { label: 'Needs fixing', cls: 'bg-amber-950/40 text-amber-400 border-amber-500/30' },
};

function statusOf(r: Row, now = new Date()): Status {
  if (!r.promotion) return 'invalid';
  const p = r.promotion;
  if (!p.is_active) return 'paused';
  if (p.ends_at && new Date(p.ends_at) <= now) return 'expired';
  if (p.starts_at && new Date(p.starts_at) > now) return 'scheduled';
  if (p.usage_limit_total && r.uses >= p.usage_limit_total) return 'used_up';
  return 'live';
}

/** Turns a DB row into something the builder can edit, even if its rules are invalid. */
function rowToDraft(raw: Record<string, unknown>): PromotionDraft & { id?: string } {
  return {
    id: raw.id as string,
    name: (raw.name as string) ?? '',
    description: (raw.description as string) ?? null,
    badge_text: (raw.badge_text as string) ?? null,
    is_active: raw.is_active as boolean,
    priority: Number(raw.priority ?? 0),
    trigger: raw.trigger as 'code' | 'automatic',
    code: (raw.code as string) ?? null,
    starts_at: (raw.starts_at as string) ?? null,
    ends_at: (raw.ends_at as string) ?? null,
    usage_limit_total: (raw.usage_limit_total as number) ?? null,
    usage_limit_per_customer: (raw.usage_limit_per_customer as number) ?? null,
    stackable: raw.stackable as boolean,
    max_discount_amount: raw.max_discount_amount == null ? null : Number(raw.max_discount_amount),
    conditions: (raw.conditions as PromotionDraft['conditions']) ?? [],
    actions: (raw.actions as PromotionDraft['actions']) ?? [],
  };
}

export default function PromotionsManager() {
  const [view, setView] = useState<'promotions' | 'tagger'>('promotions');
  const [rows, setRows] = useState<Row[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [variants, setVariants] = useState<CatalogVariant[]>([]);
  const [clubs, setClubs] = useState<CatalogClub[]>([]);
  const [leagues, setLeagues] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Status>('all');
  const [editing, setEditing] = useState<(PromotionDraft & { id?: string }) | 'new' | null>(null);

  const catalog = useBuiltCatalog(products, variants, clubs, leagues);

  const loadCatalog = useCallback(async () => {
    const [p, v, c, l] = await Promise.all([
      supabase.from('products').select('*').order('title'),
      supabase.from('product_variants').select('*'),
      supabase.from('clubs').select('*').order('name'),
      supabase.from('leagues').select('id, name').order('name'),
    ]);
    setProducts((p.data as CatalogProduct[]) ?? []);
    setVariants((v.data as CatalogVariant[]) ?? []);
    setClubs((c.data as CatalogClub[]) ?? []);
    setLeagues((l.data as { id: string; name: string }[]) ?? []);
  }, []);

  const loadPromotions = useCallback(async () => {
    const [{ data, error }, usage] = await Promise.all([
      supabase.from('promotions').select('*').order('updated_at', { ascending: false }),
      supabase.from('promotion_usage').select('*'),
    ]);
    if (error) {
      setLoadError(`Could not load promotions: ${error.message}`);
      return;
    }
    setLoadError(null);
    const used = new Map(((usage.data as { promotion_id: string; uses: number; total_discount: string | number }[]) ?? []).map((u) => [u.promotion_id, u]));
    setRows(
      (data ?? []).map((raw: Record<string, unknown>) => {
        const parsed = parsePromotionRow(raw);
        const u = used.get(String(raw.id));
        return {
          raw,
          id: String(raw.id),
          promotion: parsed.ok ? parsed.promotion : null,
          error: parsed.ok ? undefined : parsed.error.issues[0]?.message,
          uses: u?.uses ?? 0,
          totalDiscount: Number(u?.total_discount ?? 0),
        };
      }),
    );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    Promise.all([loadCatalog(), loadPromotions()]).finally(() => setLoading(false));
  }, [loadCatalog, loadPromotions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'all' && statusOf(r) !== statusFilter) return false;
      if (!q) return true;
      const hay = `${r.raw.name ?? ''} ${r.raw.code ?? ''} ${r.raw.description ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, query, statusFilter]);

  const editingId = editing && editing !== 'new' ? editing.id : undefined;
  const takenCodes = useMemo(
    () => rows.filter((r) => r.id !== editingId && r.raw.code).map((r) => String(r.raw.code).toUpperCase()),
    [rows, editingId],
  );
  const others = useMemo<EnginePromotion[]>(
    () =>
      rows
        .filter((r) => r.id !== editingId && r.promotion?.is_active)
        .map((r) => ({ ...r.promotion!, usage: { total: r.uses, customer: 0 } })),
    [rows, editingId],
  );

  const save = async (input: PromotionInput): Promise<string | null> => {
    const payload = { ...input, schema_version: SCHEMA_VERSION };
    const res = editingId
      ? await supabase.from('promotions').update(payload).eq('id', editingId)
      : await supabase.from('promotions').insert([payload]);
    if (res.error) {
      if (res.error.code === '23505') return 'Another promotion already uses this code.';
      return `Could not save: ${res.error.message}`;
    }
    setEditing(null);
    await loadPromotions();
    return null;
  };

  const toggle = async (r: Row) => {
    await supabase.from('promotions').update({ is_active: !r.raw.is_active }).eq('id', r.id);
    loadPromotions();
  };

  const remove = async (r: Row) => {
    if (r.uses > 0) {
      alert('This promotion was used in orders, so it is kept for your records. Pause it instead.');
      return;
    }
    if (!confirm(`Delete “${r.raw.name}”? This cannot be undone.`)) return;
    const { error } = await supabase.from('promotions').delete().eq('id', r.id);
    if (error) alert(error.code === '23503' ? 'This promotion was used in orders. Pause it instead.' : error.message);
    loadPromotions();
  };

  const duplicate = (r: Row) => {
    const d = rowToDraft(r.raw);
    delete d.id;
    setEditing({ ...d, name: `${d.name} (copy)`, code: d.trigger === 'code' ? `${d.code ?? ''}-COPY`.slice(0, 40) : null, is_active: false });
  };

  const counts = useMemo(() => {
    const c: Partial<Record<Status, number>> = {};
    for (const r of rows) c[statusOf(r)] = (c[statusOf(r)] ?? 0) + 1;
    return c;
  }, [rows]);

  return (
    <CatalogProvider catalog={catalog}>
      <div className="space-y-6 animate-fadeIn">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'promotions', label: 'Promotions' },
              { value: 'tagger', label: 'Product tagger' },
            ]}
          />
          <div className="flex-1" />
          {view === 'promotions' && (
            <button type="button" className={`${btnPrimary} flex items-center gap-2`} onClick={() => setEditing('new')} disabled={loading}>
              <Plus className="w-4 h-4" /> New promotion
            </button>
          )}
        </div>

        {loadError && (
          <div className="border border-red-500/30 bg-red-500/5 rounded-xl p-4 text-sm text-red-300">
            {loadError}. Make sure migration 0003 ran and your account is an admin.
          </div>
        )}

        {view === 'tagger' ? (
          <ProductTagger onChanged={loadCatalog} />
        ) : (
          <div className={`${cardCls} overflow-hidden`}>
            <div className="p-5 border-b border-[#222] flex flex-col md:flex-row md:items-center gap-3">
              <h3 className="font-bold text-lg flex items-center gap-2"><Tag className="w-5 h-5 text-[#00AEEF]" /> Promotions ({rows.length})</h3>
              <div className="flex-1" />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | Status)} className="bg-[#1a1a1a] border border-[#333] rounded-xl py-2 px-3 text-sm text-white">
                <option value="all">All statuses</option>
                {(Object.keys(STATUS_STYLE) as Status[]).map((s) => (
                  <option key={s} value={s}>{STATUS_STYLE[s].label} ({counts[s] ?? 0})</option>
                ))}
              </select>
              <div className="relative w-full md:w-64">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or code…" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl py-2 pl-9 pr-4 text-sm text-white focus:border-[#00AEEF] outline-none" />
                <Search className="w-4 h-4 text-gray-500 absolute left-3 top-2.5" />
              </div>
              <button type="button" onClick={loadPromotions} className="text-xs text-[#00AEEF] hover:underline flex items-center gap-1 font-bold"><RefreshCw className="w-3 h-3" /> Refresh</button>
            </div>

            {loading ? (
              <div className="p-12 text-center text-gray-500">Loading…</div>
            ) : filtered.length === 0 ? (
              <div className="p-12 text-center text-gray-500">
                {rows.length === 0 ? 'No promotions yet. Create one from a template.' : 'No promotions match.'}
              </div>
            ) : (
              <div className="divide-y divide-[#1f1f1f]">
                {filtered.map((r) => {
                  const st = statusOf(r);
                  const p = r.promotion;
                  const raw = r.raw;
                  return (
                    <div key={r.id} className={`p-5 flex flex-col md:flex-row md:items-center gap-4 transition hover:bg-[#161616] ${st === 'expired' || st === 'paused' ? 'opacity-70' : ''}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <span className="font-bold text-white">{String(raw.name)}</span>
                          {raw.trigger === 'code' ? (
                            <span className="font-mono text-sm font-black text-[#00AEEF] tracking-widest">{String(raw.code)}</span>
                          ) : (
                            <span className="text-[10px] font-bold text-purple-300 bg-purple-500/10 border border-purple-500/30 px-1.5 py-0.5 rounded flex items-center gap-1"><Zap className="w-3 h-3" /> AUTOMATIC</span>
                          )}
                          <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${STATUS_STYLE[st].cls}`}>{STATUS_STYLE[st].label}</span>
                          {p?.stackable && <span className="text-[10px] text-gray-400 border border-[#333] px-1.5 py-0.5 rounded flex items-center gap-1"><Layers className="w-3 h-3" /> combinable</span>}
                          {raw.legacy_promo_code_id != null && <span className="text-[10px] text-gray-500 border border-[#333] px-1.5 py-0.5 rounded">migrated</span>}
                        </div>
                        <p className="text-sm text-gray-400">
                          {p ? summarizePromotion(p, catalog.names) : (
                            <span className="text-amber-400 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Rules don’t validate ({r.error}). It is ignored at checkout until fixed.</span>
                          )}
                        </p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 mt-2">
                          <span>
                            Used {r.uses}{p?.usage_limit_total ? ` / ${p.usage_limit_total}` : ''} time{r.uses === 1 ? '' : 's'}
                            {r.totalDiscount > 0 && ` · ${formatMoney(r.totalDiscount)} given`}
                          </span>
                          {p?.usage_limit_per_customer && <span>{p.usage_limit_per_customer} per customer</span>}
                          {(p?.starts_at || p?.ends_at) && (
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {p.starts_at ? new Date(p.starts_at).toLocaleString() : 'now'} → {p.ends_at ? new Date(p.ends_at).toLocaleString() : 'no end'}
                            </span>
                          )}
                          {p && p.priority !== 0 && <span>priority {p.priority}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <IconBtn title={raw.is_active ? 'Pause' : 'Activate'} onClick={() => toggle(r)}>{raw.is_active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}</IconBtn>
                        <IconBtn title="Edit" onClick={() => setEditing(rowToDraft(raw))}><Edit3 className="w-4 h-4" /></IconBtn>
                        <IconBtn title="Duplicate" onClick={() => duplicate(r)}><Copy className="w-4 h-4" /></IconBtn>
                        <IconBtn title="Delete" danger onClick={() => remove(r)}><Trash2 className="w-4 h-4" /></IconBtn>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {editing && (
          <PromotionBuilder
            key={editing === 'new' ? 'new' : editing.id ?? 'copy'}
            initial={editing === 'new' ? undefined : editing}
            takenCodes={takenCodes}
            others={others}
            onSave={save}
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </CatalogProvider>
  );
}

function IconBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`p-2.5 bg-[#1a1a1a] border border-[#333] text-gray-300 rounded-xl transition hover:text-white ${danger ? 'hover:bg-red-600' : 'hover:bg-[#00AEEF]'}`}
    >
      {children}
    </button>
  );
}
