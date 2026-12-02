/**
 * Generates the SQL that copies old promo_codes rows into promotions, using the
 * same converter the equivalence tests cover (lib/promotions/legacy.ts).
 *
 *   npx vite-node scripts/legacy-promotions-sql.ts -- rows.json > supabase/migrations/0006_migrate_promo_codes.sql
 *
 * rows.json = the promo_codes rows (select * from promo_codes), as a JSON array.
 * Idempotent: a row is skipped when a promotion with the same legacy id or code exists.
 */
import { readFileSync } from 'node:fs';
import { legacyToPromotion, type LegacyPromoCode } from '../lib/promotions/legacy';
import { PromotionInputSchema, SCHEMA_VERSION } from '../lib/promotions/schema';

const file = process.argv.slice(2).filter((a) => a !== '--')[0];
if (!file) throw new Error('usage: legacy-promotions-sql.ts <rows.json>');
const rows = JSON.parse(readFileSync(file, 'utf8')) as (LegacyPromoCode & { usage_count?: number | null })[];

const lit = (v: unknown): string => {
  if (v == null) return 'null';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return `'${String(v).replace(/'/g, "''")}'`;
};
const json = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;

const out: string[] = [
  '-- =============================================================================',
  '-- 0006 — Copy the old promo codes into promotions',
  '--',
  `-- Generated ${new Date().toISOString().slice(0, 10)} by scripts/legacy-promotions-sql.ts from the live`,
  '-- promo_codes rows. Same rules as before (checked by lib/promotions/__tests__/legacy.test.ts):',
  '-- old codes discounted printing too, so they use "printing included".',
  '-- Safe to run more than once: codes that already exist in promotions are skipped.',
  '-- Run BEFORE deploying step 6 (the checkout stops reading promo_codes).',
  '-- =============================================================================',
  '',
  'begin;',
  '',
];

for (const row of rows.sort((a, b) => a.id - b.id)) {
  const draft = legacyToPromotion(row);
  const used = Number(row.usage_count) || 0;
  // Uses before the move aren't in promotion_redemptions: carry them as a smaller limit.
  if (draft.usage_limit_total && used > 0) draft.usage_limit_total = Math.max(1, draft.usage_limit_total - used);
  const p = PromotionInputSchema.parse(draft);
  out.push(
    `-- ${row.code}: ${row.discount_type} ${row.discount_value}${row.target_categories?.length ? ` on ${row.target_categories.join(', ')}` : ''}${row.is_active === false ? ' (inactive)' : ''}${used ? ` — used ${used}×` : ''}`,
    'insert into public.promotions (name, description, badge_text, is_active, priority, trigger, code, starts_at, ends_at,',
    '  usage_limit_total, usage_limit_per_customer, stackable, max_discount_amount, conditions, actions, schema_version, legacy_promo_code_id)',
    `select ${[
      lit(p.name),
      lit(p.description ?? null),
      'null',
      lit(p.is_active),
      lit(p.priority),
      lit(p.trigger),
      lit(p.code),
      p.starts_at ? `${lit(p.starts_at)}::timestamptz` : 'null',
      p.ends_at ? `${lit(p.ends_at)}::timestamptz` : 'null',
      lit(p.usage_limit_total ?? null),
      lit(p.usage_limit_per_customer ?? null),
      lit(p.stackable),
      lit(p.max_discount_amount ?? null),
      json(p.conditions),
      json(p.actions),
      SCHEMA_VERSION,
      row.id,
    ].join(', ')}`,
    `where not exists (select 1 from public.promotions where legacy_promo_code_id = ${row.id} or code = ${lit(p.code)});`,
    '',
  );
}

out.push('commit;', '');
process.stdout.write(out.join('\n'));
