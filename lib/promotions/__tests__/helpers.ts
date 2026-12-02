import { PromotionInputSchema, type PromotionDraft } from '../schema';
import type { EngineCartLine, EngineCustomer, EnginePromotion } from '../engine';
import type { ItemAttributes } from '../filter';

let seq = 0;

export interface LineSpec extends Partial<Omit<ItemAttributes, 'unitPrice'>> {
  id?: string;
  price: number;
  qty?: number;
  print?: number; // name & number price per unit
  patch?: number;
  gift?: boolean;
}

export function line(spec: LineSpec): EngineCartLine {
  const id = spec.id ?? `L${++seq}`;
  const customizations: EngineCartLine['customizations'] = [];
  if (spec.print != null) customizations.push({ kind: 'name_number', price: spec.print });
  if (spec.patch != null) customizations.push({ kind: 'patch', price: spec.patch });
  return {
    lineId: id,
    quantity: spec.qty ?? 1,
    isGift: spec.gift,
    customizations,
    attrs: {
      productId: spec.productId ?? `P-${id}`,
      variantId: spec.variantId ?? `V-${id}`,
      category: spec.category ?? 'Kits',
      brand: spec.brand ?? null,
      clubId: spec.clubId ?? null,
      league: spec.league ?? null,
      kitType: spec.kitType ?? null,
      season: spec.season ?? null,
      collections: spec.collections ?? [],
      gender: spec.gender ?? null,
      ageGroup: spec.ageGroup ?? null,
      size: spec.size ?? 'M',
      color: spec.color ?? null,
      tags: spec.tags ?? [],
      unitPrice: spec.price,
      compareAtPrice: spec.compareAtPrice ?? null,
    },
  };
}

/** Parses through the real Zod schema, so tests also exercise defaults/validation. */
export function promo(draft: Partial<PromotionDraft> & Pick<PromotionDraft, 'actions'>, id?: string): EnginePromotion {
  const parsed = PromotionInputSchema.parse({
    name: draft.name ?? 'Test promo',
    trigger: draft.trigger ?? 'automatic',
    ...draft,
  });
  return { ...parsed, id: id ?? `promo-${++seq}` };
}

export const guest: EngineCustomer = { userId: null, email: null, isLoggedIn: false, ordersCount: 0 };
export const member = (over: Partial<EngineCustomer> = {}): EngineCustomer => ({
  userId: 'user-1',
  email: 'fan@example.com',
  isLoggedIn: true,
  ordersCount: 3,
  ...over,
});

export const lineDiscount = (r: { lineDiscounts: { lineId: string; discount: number }[] }, id: string) =>
  r.lineDiscounts.find((l) => l.lineId === id)!.discount;
