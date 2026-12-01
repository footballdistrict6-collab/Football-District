'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { ActionDraft, ConditionDraft, EnginePromotion, PromotionDraft, PromotionInput } from '@/lib/promotions';
import { PromotionInputSchema, TEMPLATES, summarizePromotion } from '@/lib/promotions';
import ActionsEditor from './ActionsEditor';
import ConditionsEditor from './ConditionsEditor';
import TestPanel from './TestPanel';
import { useCatalog } from './catalog-context';
import { Field, NumberInput, Segmented, TextInput, Toggle, btnGhost, btnPrimary, cardCls, inputCls, subCardCls } from './ui';

type Step = 'template' | 'rewards' | 'conditions' | 'settings';
const STEPS: { id: Step; label: string }[] = [
  { id: 'template', label: 'Start' },
  { id: 'rewards', label: 'Reward' },
  { id: 'conditions', label: 'Conditions' },
  { id: 'settings', label: 'Code & limits' },
];

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  code: 'Code',
  description: 'Description',
  badge_text: 'Badge',
  starts_at: 'Start date',
  ends_at: 'End date',
  usage_limit_total: 'Total uses',
  usage_limit_per_customer: 'Uses per customer',
  max_discount_amount: 'Max discount',
  priority: 'Priority',
  actions: 'Rewards',
  conditions: 'Conditions',
};

const BLANK: PromotionDraft = {
  name: '',
  trigger: 'code',
  code: '',
  is_active: true,
  priority: 0,
  stackable: false,
  conditions: [],
  actions: [],
};

/** ISO → value for <input type="datetime-local"> in the admin's time zone. */
const isoToLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const localToIso = (v: string) => (v ? new Date(v).toISOString() : null);

function describePath(path: PropertyKey[]): string {
  const [head, idx, ...rest] = path;
  const base =
    head === 'actions' && typeof idx === 'number'
      ? `Reward ${idx + 1}`
      : head === 'conditions' && typeof idx === 'number'
        ? `Condition ${idx + 1}`
        : FIELD_LABEL[String(head)] ?? String(head ?? '');
  const tail = (typeof idx === 'number' ? rest : [idx, ...rest]).filter((p) => p !== undefined && typeof p !== 'number');
  const leaf = tail[tail.length - 1];
  return leaf ? `${base} › ${String(leaf).replace(/([A-Z])/g, ' $1').toLowerCase()}` : base;
}

export interface BuilderProps {
  initial?: PromotionDraft & { id?: string };
  /** Codes used by other promotions, upper-case. */
  takenCodes: string[];
  others: EnginePromotion[];
  onSave: (p: PromotionInput) => Promise<string | null>;
  onClose: () => void;
}

export default function PromotionBuilder({ initial, takenCodes, others, onSave, onClose }: BuilderProps) {
  const catalog = useCatalog();
  const isEdit = !!initial?.id;
  const [draft, setDraft] = useState<PromotionDraft>(initial ?? BLANK);
  const [step, setStep] = useState<Step>(initial ? 'rewards' : 'template');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const set = (patch: Partial<PromotionDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const normalized = useMemo<PromotionDraft>(
    () => ({
      ...draft,
      code: draft.trigger === 'code' ? (draft.code || '').trim() || null : null,
      description: draft.description?.trim() || null,
      badge_text: draft.badge_text?.trim() || null,
    }),
    [draft],
  );
  const parsed = useMemo(() => PromotionInputSchema.safeParse(normalized), [normalized]);
  const codeTaken = !!(normalized.code && takenCodes.includes(normalized.code.toUpperCase()));
  const issues = useMemo(() => {
    const list = parsed.success ? [] : parsed.error.issues.map((i) => ({ where: describePath(i.path), message: i.message, path: i.path }));
    if (codeTaken) list.unshift({ where: 'Code', message: 'Another promotion already uses this code', path: ['code'] });
    return list;
  }, [parsed, codeTaken]);
  const fieldError = (k: string) => issues.find((i) => i.path[0] === k)?.message;
  const valid = parsed.success && !codeTaken;
  const summary = parsed.success ? summarizePromotion(parsed.data, catalog.names) : null;

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const visibleSteps = isEdit ? STEPS.filter((s) => s.id !== 'template') : STEPS;

  const save = async () => {
    if (!parsed.success || codeTaken) return;
    setSaving(true);
    setSaveError(null);
    const err = await onSave(parsed.data);
    setSaving(false);
    if (err) setSaveError(err);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className={`${cardCls} shadow-2xl`}>
          {/* header */}
          <div className="flex flex-wrap items-center gap-4 p-5 border-b border-[#222]">
            <div className="flex-1 min-w-0">
              <h2 className="text-xl font-extrabold truncate">{isEdit ? `Edit: ${initial?.name}` : 'New promotion'}</h2>
              <p className="text-xs text-gray-500">Build the offer step by step. The summary and test on the right update as you go.</p>
            </div>
            <div className="flex bg-[#0a0a0a] p-1 rounded-xl border border-[#222] gap-1">
              {visibleSteps.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${step === s.id ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}
                >
                  {i + 1}. {s.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-[#1f1f1f] text-gray-400" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-0">
            {/* main */}
            <div className="p-5 space-y-6 border-r border-[#1f1f1f] min-w-0">
              {step === 'template' && (
                <Templates
                  onPick={(d) => {
                    setDraft({ ...d, code: d.trigger === 'code' ? draft.code || '' : null });
                    setStep('rewards');
                  }}
                />
              )}
              {step === 'rewards' && (
                <Section title="What the customer gets" hint="Add one or more rewards. Each one is applied in order to the items still at full price.">
                  <ActionsEditor value={draft.actions as ActionDraft[]} onChange={(actions) => set({ actions })} />
                </Section>
              )}
              {step === 'conditions' && (
                <Section title="When it applies" hint="All conditions must be met. Use an “any of” group for either/or.">
                  <ConditionsEditor value={(draft.conditions ?? []) as ConditionDraft[]} onChange={(conditions) => set({ conditions })} />
                </Section>
              )}
              {step === 'settings' && <Settings draft={draft} set={set} fieldError={fieldError} />}

              <div className="flex justify-between pt-2">
                {stepIndex > (isEdit ? 1 : 0) ? (
                  <button type="button" className={`${btnGhost} flex items-center gap-1.5`} onClick={() => setStep(STEPS[stepIndex - 1].id)}>
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                ) : <span />}
                {stepIndex < STEPS.length - 1 && step !== 'template' && (
                  <button type="button" className={`${btnGhost} flex items-center gap-1.5`} onClick={() => setStep(STEPS[stepIndex + 1].id)}>
                    Next <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* sidebar */}
            <aside className="p-5 space-y-4 lg:sticky lg:top-0 self-start">
              <div className={`${subCardCls} p-4`}>
                <div className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2">Summary</div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-bold text-white">{draft.name || 'Untitled'}</span>
                  {draft.trigger === 'code' ? (
                    normalized.code && <span className="font-mono text-xs text-[#00AEEF] bg-[#00AEEF]/10 px-1.5 py-0.5 rounded">{normalized.code.toUpperCase()}</span>
                  ) : (
                    <span className="text-[10px] font-bold text-purple-300 bg-purple-500/10 border border-purple-500/30 px-1.5 py-0.5 rounded">AUTOMATIC</span>
                  )}
                </div>
                <p className="text-sm text-gray-300 leading-relaxed">{summary ?? <span className="text-gray-500">Complete the rules to see a summary.</span>}</p>
                {draft.badge_text && (
                  <span className="inline-block mt-2 text-[10px] font-black uppercase bg-[#00AEEF] text-white px-2 py-0.5 rounded">{draft.badge_text}</span>
                )}
              </div>

              {issues.length > 0 ? (
                <div className="border border-amber-500/30 bg-amber-500/5 rounded-xl p-3 space-y-1">
                  {issues.slice(0, 8).map((i, k) => (
                    <p key={k} className="text-xs text-amber-300 flex gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                      <span><b>{i.where}:</b> {i.message}</span>
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-green-400 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Ready to save</p>
              )}

              <TestPanel draft={parsed.success ? parsed.data : null} others={others} />

              {saveError && <p className="text-xs text-red-400">{saveError}</p>}
              <div className="flex gap-2">
                <button type="button" className={`${btnGhost} flex-1 py-2.5`} onClick={onClose}>Cancel</button>
                <button type="button" className={`${btnPrimary} flex-2`} disabled={!valid || saving} onClick={save}>
                  {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create promotion'}
                </button>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-bold text-lg">{title}</h3>
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Templates({ onPick }: { onPick: (d: PromotionDraft) => void }) {
  const groups: { id: 'classic' | 'football'; title: string }[] = [
    { id: 'classic', title: 'Classic offers' },
    { id: 'football', title: 'Football store offers' },
  ];
  return (
    <div className="space-y-6">
      <Section title="Start from a template" hint="Templates fill in the rules; you can change everything afterwards.">
        <button type="button" onClick={() => onPick({ ...BLANK })} className={`${subCardCls} p-4 text-left hover:border-[#00AEEF] transition w-full`}>
          <div className="font-bold text-sm">Blank promotion</div>
          <div className="text-xs text-gray-500">Start from scratch.</div>
        </button>
      </Section>
      {groups.map((g) => (
        <div key={g.id}>
          <div className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2">{g.title}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {TEMPLATES.filter((t) => t.group === g.id).map((t) => (
              <button key={t.id} type="button" onClick={() => onPick(t.build())} className={`${subCardCls} p-4 text-left hover:border-[#00AEEF] transition`}>
                <div className="font-bold text-sm flex items-center gap-1.5">
                  {g.id === 'football' && <Sparkles className="w-3.5 h-3.5 text-[#00AEEF]" />} {t.title}
                </div>
                <div className="text-xs text-gray-500 mt-0.5">{t.description}</div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Settings({
  draft,
  set,
  fieldError,
}: {
  draft: PromotionDraft;
  set: (p: Partial<PromotionDraft>) => void;
  fieldError: (k: string) => string | undefined;
}) {
  return (
    <div className="space-y-6">
      <Section title="Name & how customers get it">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Name (internal)" error={fieldError('name')}>
            <TextInput value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Summer kits 20%" />
          </Field>
          <Field label="Badge on product cards (optional)" hint="e.g. “Complete the kit & save”. Automatic promotions only." error={fieldError('badge_text')}>
            <TextInput value={draft.badge_text ?? ''} onChange={(e) => set({ badge_text: e.target.value })} maxLength={60} />
          </Field>
        </div>
        <Field label="Description (optional)" hint="Shown to customers on the storefront for automatic promotions">
          <textarea value={draft.description ?? ''} onChange={(e) => set({ description: e.target.value })} rows={2} className={inputCls} />
        </Field>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Customers get it">
            <Segmented
              value={draft.trigger}
              onChange={(trigger) => set({ trigger, code: trigger === 'code' ? draft.code ?? '' : null })}
              options={[
                { value: 'code', label: 'By entering a code' },
                { value: 'automatic', label: 'Automatically' },
              ]}
            />
          </Field>
          {draft.trigger === 'code' && (
            <Field label="Code" error={fieldError('code')} hint="Not case-sensitive">
              <TextInput value={draft.code ?? ''} onChange={(e) => set({ code: e.target.value.toUpperCase() })} className="font-mono tracking-widest" placeholder="SUMMER26" />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Dates & limits">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Starts (optional)" error={fieldError('starts_at')}>
            <input type="datetime-local" value={isoToLocal(draft.starts_at)} onChange={(e) => set({ starts_at: localToIso(e.target.value) })} className={`${inputCls} scheme-dark`} />
          </Field>
          <Field label="Ends (optional)" error={fieldError('ends_at')}>
            <input type="datetime-local" value={isoToLocal(draft.ends_at)} onChange={(e) => set({ ends_at: localToIso(e.target.value) })} className={`${inputCls} scheme-dark`} />
          </Field>
          <Field label="Total uses (optional)" hint="Across all customers" error={fieldError('usage_limit_total')}>
            <NumberInput integer value={draft.usage_limit_total} onChange={(v) => set({ usage_limit_total: v ?? null })} min={1} placeholder="Unlimited" />
          </Field>
          <Field label="Uses per customer (optional)" hint="Counted by account, or email for guests" error={fieldError('usage_limit_per_customer')}>
            <NumberInput integer value={draft.usage_limit_per_customer} onChange={(v) => set({ usage_limit_per_customer: v ?? null })} min={1} placeholder="Unlimited" />
          </Field>
          <Field label="Max discount per order (optional)" error={fieldError('max_discount_amount')}>
            <NumberInput value={draft.max_discount_amount} onChange={(v) => set({ max_discount_amount: v ?? null })} prefix="$" min={0} placeholder="No cap" />
          </Field>
        </div>
      </Section>

      <Section title="Combining with other promotions">
        <div className={`${subCardCls} p-4 space-y-4`}>
          <Toggle
            checked={draft.stackable ?? false}
            onChange={(stackable) => set({ stackable })}
            label="Can be combined"
            hint="Applies together with other combinable promotions. If off, the store picks whichever single offer saves the customer more."
          />
          <div className="flex items-center gap-3">
            <div className="w-28"><NumberInput integer value={draft.priority} onChange={(v) => set({ priority: v ?? 0 })} min={-1000} max={1000} /></div>
            <p className="text-[11px] text-gray-500">Priority: combinable promotions apply highest first; also breaks ties.</p>
          </div>
          <Toggle checked={draft.is_active ?? true} onChange={(is_active) => set({ is_active })} label="Active" hint="Turn off to pause without deleting" />
        </div>
      </Section>
    </div>
  );
}
