'use client';

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Search, Tags, Wand2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { CatalogProduct } from '@/lib/promotions';
import { AGE_GROUPS, GENDERS, KIT_TYPES } from '@/lib/promotions';
import { suggestAttributes, type TagSuggestion } from '@/lib/promotions/tagging';
import { useCatalog } from './catalog-context';
import { Field, MultiPicker, SinglePicker, TextInput, btnGhost, btnPrimary, cardCls, inputCls, subCardCls } from './ui';

type Missing = 'any' | 'club' | 'kit_type' | 'brand' | 'season' | 'gender' | 'tags';

/** keep = leave as is, set = overwrite, clear = empty it. */
type Mode<T> = { mode: 'keep' } | { mode: 'set'; value: T } | { mode: 'clear' };
const keep = { mode: 'keep' } as const;

interface Bulk {
  club: Mode<string>; // club id, or "new:<name>"
  league: Mode<string>;
  kit_type: Mode<string>;
  brand: Mode<string>;
  season: Mode<string>;
  gender: Mode<string>;
  age_group: Mode<string>;
  addTags: string[];
  removeTags: string[];
  addCollections: string[];
  removeCollections: string[];
}
const EMPTY_BULK: Bulk = {
  club: keep, league: keep, kit_type: keep, brand: keep, season: keep, gender: keep, age_group: keep,
  addTags: [], removeTags: [], addCollections: [], removeCollections: [],
};

const lc = (s: string) => s.trim().toLowerCase();
const merge = (have: string[] | null | undefined, add: string[], remove: string[]) => {
  const out = (have ?? []).filter((t) => !remove.some((r) => lc(r) === lc(t)));
  for (const a of add) if (!out.some((t) => lc(t) === lc(a))) out.push(a.trim());
  return out;
};
const sameList = (a: string[] | null | undefined, b: string[]) => JSON.stringify(a ?? []) === JSON.stringify(b);

async function inChunks<T>(items: T[], size: number, fn: (x: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

export default function ProductTagger({ onChanged }: { onChanged: () => Promise<void> }) {
  const catalog = useCatalog();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [missing, setMissing] = useState<Missing>('any');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<Bulk>(EMPTY_BULK);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<{ product: CatalogProduct; s: TagSuggestion; on: boolean }[] | null>(null);

  const clubName = (id: string | null | undefined) => (id ? catalog.names.clubs?.[id] ?? '?' : '');

  const filtered = useMemo(() => {
    const q = lc(query);
    return catalog.products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (q && !lc(`${p.title} ${clubName(p.club_id)} ${(p.tags ?? []).join(' ')}`).includes(q)) return false;
      switch (missing) {
        case 'club': return !p.club_id;
        case 'kit_type': return !p.kit_type;
        case 'brand': return !p.brand;
        case 'season': return !p.season;
        case 'gender': return !p.gender;
        case 'tags': return !(p.tags ?? []).length;
        default: return true;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, query, category, missing]);

  const allOn = filtered.length > 0 && filtered.every((p) => selected.has(String(p.id)));
  const toggleAll = () => {
    const next = new Set(selected);
    for (const p of filtered) {
      if (allOn) next.delete(String(p.id));
      else next.add(String(p.id));
    }
    setSelected(next);
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const leagueIdByName = useMemo(() => new Map(catalog.leagues.map((l) => [lc(l.name), l.id])), [catalog.leagues]);

  /** Creates clubs that don't exist yet; returns name(lower) → id. */
  const ensureClubs = async (wanted: { name: string; league?: string | null }[]) => {
    const byName = new Map(catalog.clubs.map((c) => [lc(c.name), c.id]));
    const create = new Map<string, { name: string; league_id: string | null }>();
    for (const w of wanted) {
      const k = lc(w.name);
      if (!byName.has(k) && !create.has(k)) {
        create.set(k, { name: w.name.trim(), league_id: (w.league && leagueIdByName.get(lc(w.league))) || null });
      }
    }
    if (create.size) {
      const { data, error } = await supabase.from('clubs').insert([...create.values()]).select('id, name');
      if (error) throw new Error(`Could not create clubs: ${error.message}`);
      for (const c of data ?? []) byName.set(lc(c.name), c.id);
    }
    return byName;
  };

  const applyBulk = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    setNotice(null);
    try {
      const scalar: Record<string, unknown> = {};
      const put = (col: string, m: Mode<string>) => {
        if (m.mode === 'set' && m.value.trim()) scalar[col] = m.value.trim();
        if (m.mode === 'clear') scalar[col] = null;
      };
      if (bulk.club.mode === 'set' && bulk.club.value.startsWith('new:')) {
        const name = bulk.club.value.slice(4);
        const league = bulk.league.mode === 'set' ? bulk.league.value : catalog.productById.get(ids[0])?.league;
        const map = await ensureClubs([{ name, league }]);
        scalar.club_id = map.get(lc(name));
      } else if (bulk.club.mode === 'set') scalar.club_id = bulk.club.value;
      else if (bulk.club.mode === 'clear') scalar.club_id = null;
      put('league', bulk.league);
      put('kit_type', bulk.kit_type);
      put('brand', bulk.brand);
      put('season', bulk.season);
      put('gender', bulk.gender);
      put('age_group', bulk.age_group);

      if (Object.keys(scalar).length) {
        const { error } = await supabase.from('products').update(scalar).in('id', ids);
        if (error) throw new Error(error.message);
      }

      const touchesLists = bulk.addTags.length || bulk.removeTags.length || bulk.addCollections.length || bulk.removeCollections.length;
      let listUpdates = 0;
      if (touchesLists) {
        const changes = ids
          .map((id) => catalog.productById.get(id))
          .filter((p): p is CatalogProduct => !!p)
          .map((p) => ({
            p,
            tags: merge(p.tags, bulk.addTags, bulk.removeTags),
            collections: merge(p.collections, bulk.addCollections, bulk.removeCollections),
          }))
          .filter((c) => !sameList(c.p.tags, c.tags) || !sameList(c.p.collections, c.collections));
        await inChunks(changes, 8, async (c) => {
          const { error } = await supabase.from('products').update({ tags: c.tags, collections: c.collections }).eq('id', c.p.id);
          if (error) throw new Error(error.message);
        });
        listUpdates = changes.length;
      }

      await onChanged();
      setBulk(EMPTY_BULK);
      setNotice(`Updated ${Object.keys(scalar).length ? ids.length : listUpdates} product(s).`);
    } catch (e) {
      setNotice(`⚠ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const suggest = () => {
    const names = catalog.clubs.map((c) => c.name);
    const list = filtered
      .map((product) => ({ product, s: suggestAttributes(product, names), on: true }))
      .filter((x) => Object.keys(x.s).length > 0);
    setSuggestions(list);
  };

  const applySuggestions = async () => {
    if (!suggestions) return;
    const chosen = suggestions.filter((x) => x.on);
    setBusy(true);
    setNotice(null);
    try {
      const clubMap = await ensureClubs(chosen.filter((x) => x.s.club).map((x) => ({ name: x.s.club!, league: x.product.league })));
      await inChunks(chosen, 8, async ({ product: p, s }) => {
        const patch: Record<string, unknown> = {};
        if (s.club) patch.club_id = clubMap.get(lc(s.club));
        if (s.season) patch.season = s.season;
        if (s.brand) patch.brand = s.brand;
        if (s.addTags) patch.tags = merge(p.tags, s.addTags, []);
        const { error } = await supabase.from('products').update(patch).eq('id', p.id);
        if (error) throw new Error(error.message);
      });
      await onChanged();
      setSuggestions(null);
      setNotice(`Applied suggestions to ${chosen.length} products.`);
    } catch (e) {
      setNotice(`⚠ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const clubOptions = useMemo(() => catalog.options.clubs, [catalog]);

  return (
    <div className="space-y-6">
      <div className={`${subCardCls} p-4 text-xs text-gray-400 leading-relaxed`}>
        Promotions target products by <b className="text-gray-200">club, kit type, brand, season, tags</b> and more. Fill these in here, in bulk.
        Same-team bundles need the <b className="text-gray-200">club</b> set; the Full Kit template looks for the tags <b className="text-gray-200">shorts</b> and <b className="text-gray-200">socks</b>.
      </div>

      {notice && <div className={`text-sm rounded-xl px-4 py-3 border ${notice.startsWith('⚠') ? 'text-red-300 border-red-500/30 bg-red-500/5' : 'text-green-300 border-green-500/30 bg-green-500/5'}`}>{notice}</div>}

      {suggestions && (
        <div className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center gap-3">
            <Wand2 className="w-5 h-5 text-[#00AEEF]" />
            <h3 className="font-bold">Suggestions from product titles ({suggestions.filter((x) => x.on).length} of {suggestions.length})</h3>
            <div className="flex-1" />
            <button type="button" className={btnGhost} onClick={() => setSuggestions(null)}>Cancel</button>
            <button type="button" className={btnPrimary} disabled={busy || !suggestions.some((x) => x.on)} onClick={applySuggestions}>{busy ? 'Applying…' : 'Apply selected'}</button>
          </div>
          <p className="text-xs text-gray-500">Only empty fields are filled. Clubs that don’t exist yet are created. Untick anything that looks wrong.</p>
          {suggestions.length === 0 ? (
            <p className="text-sm text-gray-500">Nothing to suggest for the products shown.</p>
          ) : (
            <div className="max-h-[420px] overflow-auto divide-y divide-[#1f1f1f] border border-[#1f1f1f] rounded-xl">
              {suggestions.map((x, i) => (
                <label key={x.product.id} className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-[#161616]">
                  <input type="checkbox" className="accent-[#00AEEF]" checked={x.on} onChange={() => setSuggestions(suggestions.map((y, j) => (j === i ? { ...y, on: !y.on } : y)))} />
                  <span className="flex-1 min-w-0 truncate text-gray-300">{x.product.title}</span>
                  {x.s.club && <Chip c="text-[#7fd8f7]">{x.s.club}{catalog.clubs.some((c) => lc(c.name) === lc(x.s.club!)) ? '' : ' (new)'}</Chip>}
                  {x.s.season && <Chip>{x.s.season}</Chip>}
                  {x.s.brand && <Chip>{x.s.brand}</Chip>}
                  {x.s.addTags?.map((t) => <Chip key={t} c="text-purple-300">#{t}</Chip>)}
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-[#222] flex flex-wrap items-center gap-3">
          <h3 className="font-bold flex items-center gap-2"><Tags className="w-5 h-5 text-[#00AEEF]" /> Product tagger</h3>
          <div className="flex-1" />
          <div className="relative w-56">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className={`${inputCls} py-2 pl-8`} />
            <Search className="w-4 h-4 text-gray-500 absolute left-2.5 top-2.5" />
          </div>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} w-auto py-2`}>
            <option value="all">All categories</option>
            {catalog.options.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <select value={missing} onChange={(e) => setMissing(e.target.value as Missing)} className={`${inputCls} w-auto py-2`}>
            <option value="any">Any</option>
            <option value="club">Missing club</option>
            <option value="kit_type">Missing kit type</option>
            <option value="brand">Missing brand</option>
            <option value="season">Missing season</option>
            <option value="gender">Missing gender</option>
            <option value="tags">No tags</option>
          </select>
          <button type="button" className={`${btnGhost} flex items-center gap-1.5`} onClick={suggest} disabled={busy}>
            <Wand2 className="w-3.5 h-3.5" /> Suggest from titles
          </button>
        </div>

        {selected.size > 0 && (
          <BulkPanel
            count={selected.size}
            bulk={bulk}
            setBulk={setBulk}
            clubOptions={clubOptions}
            busy={busy}
            onApply={applyBulk}
            onClear={() => setSelected(new Set())}
          />
        )}

        <div className="overflow-x-auto max-h-[640px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0a0a0a] text-[10px] uppercase text-gray-500 font-extrabold border-b border-[#222] sticky top-0">
              <tr>
                <th className="px-3 py-3 w-8"><input type="checkbox" className="accent-[#00AEEF]" checked={allOn} onChange={toggleAll} aria-label="Select all shown" /></th>
                <th className="px-3 py-3">Product ({filtered.length})</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Club</th>
                <th className="px-3 py-3">League</th>
                <th className="px-3 py-3">Kit</th>
                <th className="px-3 py-3">Brand</th>
                <th className="px-3 py-3">Season</th>
                <th className="px-3 py-3">Who</th>
                <th className="px-3 py-3">Tags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a1a1a]">
              {filtered.map((p) => {
                const id = String(p.id);
                const on = selected.has(id);
                return (
                  <tr key={id} onClick={() => toggle(id)} className={`cursor-pointer ${on ? 'bg-[#00AEEF]/5' : 'hover:bg-[#161616]'}`}>
                    <td className="px-3 py-2"><input type="checkbox" className="accent-[#00AEEF]" checked={on} onChange={() => toggle(id)} onClick={(e) => e.stopPropagation()} /></td>
                    <td className="px-3 py-2 text-gray-200 max-w-[280px] truncate" title={p.title}>{p.title}</td>
                    <td className="px-3 py-2 text-gray-400">{p.category}</td>
                    <td className="px-3 py-2">{p.club_id ? <span className="text-[#7fd8f7]">{clubName(p.club_id)}</span> : <Dash />}</td>
                    <td className="px-3 py-2 text-gray-400">{p.league ?? <Dash />}</td>
                    <td className="px-3 py-2 text-gray-400">{p.kit_type ?? <Dash />}</td>
                    <td className="px-3 py-2 text-gray-400">{p.brand ?? <Dash />}</td>
                    <td className="px-3 py-2 text-gray-400">{p.season ?? <Dash />}</td>
                    <td className="px-3 py-2 text-gray-400">{[p.gender, p.age_group].filter(Boolean).join(' · ') || <Dash />}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">{(p.tags ?? []).map((t) => <Chip key={t} c="text-purple-300">#{t}</Chip>)}{(p.collections ?? []).map((c) => <Chip key={c} c="text-amber-300">{c}</Chip>)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const Dash = () => <span className="text-gray-700">—</span>;
const Chip = ({ children, c = 'text-gray-300' }: { children: React.ReactNode; c?: string }) => (
  <span className={`shrink-0 bg-[#1a1a1a] border border-[#333] rounded px-1.5 py-0.5 text-[10px] font-semibold ${c}`}>{children}</span>
);

function BulkPanel({
  count,
  bulk,
  setBulk,
  clubOptions,
  busy,
  onApply,
  onClear,
}: {
  count: number;
  bulk: Bulk;
  setBulk: (b: Bulk) => void;
  clubOptions: { value: string; label: string; hint?: string }[];
  busy: boolean;
  onApply: () => void;
  onClear: () => void;
}) {
  const catalog = useCatalog();
  const [newClub, setNewClub] = useState('');
  const set = <K extends keyof Bulk>(k: K, v: Bulk[K]) => setBulk({ ...bulk, [k]: v });
  const changed =
    (Object.keys(bulk) as (keyof Bulk)[]).some((k) => {
      const v = bulk[k];
      return Array.isArray(v) ? v.length > 0 : v.mode !== 'keep';
    });

  return (
    <div className="p-4 border-b border-[#222] bg-[#0f1a1f] space-y-4">
      <div className="flex items-center gap-3">
        <span className="text-sm font-bold text-[#00AEEF]">{count} selected</span>
        <span className="text-xs text-gray-500">Only the fields you change are updated.</span>
        <div className="flex-1" />
        <button type="button" className={`${btnGhost} flex items-center gap-1`} onClick={onClear}><X className="w-3 h-3" /> Clear selection</button>
        <button type="button" className={`${btnPrimary} flex items-center gap-1.5`} disabled={!changed || busy} onClick={onApply}>
          <CheckCircle2 className="w-4 h-4" /> {busy ? 'Saving…' : `Apply to ${count}`}
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <ModeField label="Club" mode={bulk.club} onMode={(m) => set('club', m)}>
          {bulk.club.mode === 'set' && (
            <div className="space-y-2">
              <SinglePicker
                value={bulk.club.value.startsWith('new:') ? undefined : bulk.club.value || undefined}
                onChange={(v) => set('club', { mode: 'set', value: v ?? '' })}
                options={clubOptions}
                placeholder="Pick a club…"
              />
              <div className="flex gap-1.5">
                <TextInput value={newClub} onChange={(e) => setNewClub(e.target.value)} placeholder="…or new club name" />
                <button type="button" className={btnGhost} disabled={!newClub.trim()} onClick={() => set('club', { mode: 'set', value: `new:${newClub.trim()}` })}>Use</button>
              </div>
              {bulk.club.value.startsWith('new:') && <p className="text-[11px] text-[#7fd8f7]">Will create “{bulk.club.value.slice(4)}”</p>}
            </div>
          )}
        </ModeField>
        <ModeField label="League" mode={bulk.league} onMode={(m) => set('league', m)}>
          {bulk.league.mode === 'set' && (
            <SinglePicker value={bulk.league.value || undefined} onChange={(v) => set('league', { mode: 'set', value: v ?? '' })} options={catalog.options.leagues} />
          )}
        </ModeField>
        <EnumField label="Kit type" mode={bulk.kit_type} onMode={(m) => set('kit_type', m)} values={KIT_TYPES} />
        <TextField label="Brand" mode={bulk.brand} onMode={(m) => set('brand', m)} suggestions={catalog.options.brands.map((b) => b.value)} />
        <TextField label="Season" mode={bulk.season} onMode={(m) => set('season', m)} suggestions={catalog.options.seasons.map((b) => b.value)} placeholder="2026-2027" />
        <EnumField label="Gender" mode={bulk.gender} onMode={(m) => set('gender', m)} values={GENDERS} />
        <EnumField label="Age group" mode={bulk.age_group} onMode={(m) => set('age_group', m)} values={AGE_GROUPS} />
        <div />
        <Field label="Add tags"><MultiPicker value={bulk.addTags} onChange={(v) => set('addTags', v ?? [])} options={catalog.options.tags} allowCustom placeholder="shorts, socks…" /></Field>
        <Field label="Remove tags"><MultiPicker value={bulk.removeTags} onChange={(v) => set('removeTags', v ?? [])} options={catalog.options.tags} allowCustom /></Field>
        <Field label="Add to collection"><MultiPicker value={bulk.addCollections} onChange={(v) => set('addCollections', v ?? [])} options={catalog.options.collections} allowCustom placeholder="World Cup 2026…" /></Field>
        <Field label="Remove from collection"><MultiPicker value={bulk.removeCollections} onChange={(v) => set('removeCollections', v ?? [])} options={catalog.options.collections} allowCustom /></Field>
      </div>
    </div>
  );
}

function ModeField({ label, mode, onMode, children }: { label: string; mode: Mode<string>; onMode: (m: Mode<string>) => void; children?: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-xs font-bold text-gray-300">{label}</span>
        <div className="flex-1" />
        {(['keep', 'set', 'clear'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onMode(m === 'set' ? { mode: 'set', value: mode.mode === 'set' ? mode.value : '' } : { mode: m })}
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${mode.mode === m ? 'bg-[#00AEEF]/20 text-[#00AEEF]' : 'text-gray-500 hover:text-gray-300'}`}
          >
            {m === 'keep' ? 'unchanged' : m}
          </button>
        ))}
      </div>
      {mode.mode === 'keep' && <div className="text-[11px] text-gray-600 py-2.5">Leave as is</div>}
      {mode.mode === 'clear' && <div className="text-[11px] text-amber-400 py-2.5">Will be emptied</div>}
      {children}
    </div>
  );
}

function EnumField({ label, mode, onMode, values }: { label: string; mode: Mode<string>; onMode: (m: Mode<string>) => void; values: readonly string[] }) {
  return (
    <ModeField label={label} mode={mode} onMode={onMode}>
      {mode.mode === 'set' && (
        <select value={mode.value} onChange={(e) => onMode({ mode: 'set', value: e.target.value })} className={inputCls}>
          <option value="">Choose…</option>
          {values.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      )}
    </ModeField>
  );
}

function TextField({ label, mode, onMode, suggestions, placeholder }: { label: string; mode: Mode<string>; onMode: (m: Mode<string>) => void; suggestions: string[]; placeholder?: string }) {
  const id = `dl-${label}`;
  return (
    <ModeField label={label} mode={mode} onMode={onMode}>
      {mode.mode === 'set' && (
        <>
          <input list={id} value={mode.value} onChange={(e) => onMode({ mode: 'set', value: e.target.value })} placeholder={placeholder} className={inputCls} />
          <datalist id={id}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        </>
      )}
    </ModeField>
  );
}
