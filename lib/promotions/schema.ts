/**
 * Promotion rules — the single definition shared by the admin builder (form
 * validation), the API (validates before saving / after loading from the DB) and
 * the engine (types).
 *
 * Money in rules is in DOLLARS as the admin types it ($9.99). The engine converts
 * to integer cents internally.
 */
import { z } from 'zod';

export const SCHEMA_VERSION = 1;

export const KIT_TYPES = ['home', 'away', 'third', 'goalkeeper', 'training', 'other'] as const;
export const GENDERS = ['men', 'women', 'unisex'] as const;
export const AGE_GROUPS = ['adult', 'kids'] as const;
export const CUSTOMIZATION_KINDS = ['name_number', 'patch'] as const;

const money = z.number().finite().min(0).max(100_000);
const positiveMoney = z.number().finite().gt(0).max(100_000);
const percent = z.number().finite().gt(0).max(100);
const qty = z.number().int().min(1).max(999);
const strList = z.array(z.string().trim().min(1).max(200)).max(1000);
const message = z.string().trim().min(1).max(200).optional();
const label = z.string().trim().min(1).max(80).optional();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');

// ============================================================================ item filter
/**
 * Selects cart items. All criteria given are ANDed; values inside one criterion are
 * ORed. An empty filter matches every item. Text matching is case-insensitive.
 * Price criteria use the item's base unit price (customisation excluded).
 */
export const ItemFilterSchema = z
  .object({
    productIds: strList.optional(),
    variantIds: strList.optional(),
    excludeProductIds: strList.optional(),
    excludeVariantIds: strList.optional(),
    categories: strList.optional(),
    brands: strList.optional(),
    clubIds: strList.optional(),
    leagues: strList.optional(),
    kitTypes: z.array(z.enum(KIT_TYPES)).optional(),
    seasons: strList.optional(),
    collections: strList.optional(),
    genders: z.array(z.enum(GENDERS)).optional(),
    ageGroups: z.array(z.enum(AGE_GROUPS)).optional(),
    sizes: strList.optional(),
    colors: strList.optional(),
    tags: strList.optional(),
    excludeTags: strList.optional(),
    minPrice: money.optional(),
    maxPrice: money.optional(),
    onSale: z.boolean().optional(),
  })
  .refine((f) => f.minPrice == null || f.maxPrice == null || f.minPrice <= f.maxPrice, {
    message: 'Minimum price must not exceed maximum price',
    path: ['maxPrice'],
  });
export type ItemFilter = z.infer<typeof ItemFilterSchema>;

// ============================================================================ customisation
/**
 * How an action treats name/number printing and patches on the items it discounts:
 *   exclude — discount the item only; printing is charged in full
 *   include — the discount applies to item + printing
 *   free    — discount the item as configured AND make its printing free
 */
export const CustomizationModeSchema = z.enum(['exclude', 'include', 'free']);
export type CustomizationMode = z.infer<typeof CustomizationModeSchema>;

// ============================================================================ rewards
const FreeReward = z.object({ type: z.literal('free') });
const PercentReward = z.object({ type: z.literal('percent_off'), percent });
const AmountReward = z.object({ type: z.literal('amount_off'), amount: positiveMoney });
const FixedPriceReward = z.object({ type: z.literal('fixed_price'), price: money });

/** Reward applied to each selected item. */
export const RewardSchema = z.discriminatedUnion('type', [FreeReward, PercentReward, AmountReward, FixedPriceReward]);
export type Reward = z.infer<typeof RewardSchema>;

const ItemRewardSchema = z.discriminatedUnion('type', [PercentReward, AmountReward, FixedPriceReward]);
const TierRewardSchema = z.discriminatedUnion('type', [PercentReward, AmountReward]);

// ============================================================================ conditions
const CartSubtotalCondition = z
  .object({
    type: z.literal('cart_subtotal'),
    min: money.optional(),
    max: money.optional(),
    filter: ItemFilterSchema.optional(),
    label,
    message,
  })
  .refine((c) => c.min != null || c.max != null, { message: 'Set a minimum or a maximum' });

const CartQuantityCondition = z
  .object({
    type: z.literal('cart_quantity'),
    min: qty.optional(),
    max: qty.optional(),
    filter: ItemFilterSchema.optional(),
    label,
    message,
  })
  .refine((c) => c.min != null || c.max != null, { message: 'Set a minimum or a maximum' });

const ContainsCondition = z.object({
  type: z.literal('contains'),
  filter: ItemFilterSchema,
  minQuantity: qty.default(1),
  label,
  message,
});

/**
 * ignore_items — matching items never count toward conditions and are never
 *                discounted by this promo (e.g. "not valid on new-season kits").
 * block_cart   — the promo does not apply at all while such an item is in the bag.
 */
const ExcludesCondition = z.object({
  type: z.literal('excludes'),
  filter: ItemFilterSchema,
  mode: z.enum(['ignore_items', 'block_cart']).default('ignore_items'),
  label,
  message,
});

const FirstOrderCondition = z.object({ type: z.literal('first_order_only'), message });
const LoggedInCondition = z.object({ type: z.literal('logged_in_only'), message });

const CustomerInCondition = z
  .object({
    type: z.literal('customer_in'),
    userIds: strList.optional(),
    emails: z.array(z.string().trim().toLowerCase().pipe(z.email())).max(1000).optional(),
    message,
  })
  .refine((c) => (c.userIds?.length ?? 0) + (c.emails?.length ?? 0) > 0, { message: 'Add at least one customer' });

const MinOrdersCondition = z.object({
  type: z.literal('min_orders_count'),
  min: z.number().int().min(1).max(10_000),
  message,
});

/** days: 0 = Sunday … 6 = Saturday. A window like 22:00–02:00 crosses midnight. */
const ScheduleCondition = z
  .object({
    type: z.literal('schedule'),
    days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    startTime: hhmm.optional(),
    endTime: hhmm.optional(),
    timezone: z.string().min(1).default('Asia/Beirut'),
    message,
  })
  .refine((c) => (c.startTime == null) === (c.endTime == null), { message: 'Set both start and end time' })
  .refine((c) => (c.days?.length ?? 0) > 0 || c.startTime != null, { message: 'Pick days or a time window' });

const LeafConditionSchema = z.discriminatedUnion('type', [
  CartSubtotalCondition,
  CartQuantityCondition,
  ContainsCondition,
  ExcludesCondition,
  FirstOrderCondition,
  LoggedInCondition,
  CustomerInCondition,
  MinOrdersCondition,
  ScheduleCondition,
]);
export type LeafCondition = z.infer<typeof LeafConditionSchema>;

/** Passes when at least one inner condition passes. Not nestable. */
const AnyOfCondition = z.object({
  type: z.literal('any_of'),
  conditions: z.array(LeafConditionSchema).min(1).max(10),
  message,
});

export const ConditionSchema = z.union([LeafConditionSchema, AnyOfCondition]);
export type Condition = z.infer<typeof ConditionSchema>;

// ============================================================================ actions
const customization = CustomizationModeSchema.default('exclude');
const target = ItemFilterSchema.default({});
const select = z.enum(['cheapest', 'most_expensive']);

const PercentageOffAction = z.object({
  type: z.literal('percentage_off'),
  target,
  percent,
  customization,
});

/** cart: one amount spread over all matching items. per_item: amount off each matching item. */
const FixedOffAction = z.object({
  type: z.literal('fixed_off'),
  target,
  amount: positiveMoney,
  scope: z.enum(['cart', 'per_item']).default('cart'),
  customization,
});

/** Each matching item costs `price`. */
const FixedPriceAction = z.object({
  type: z.literal('fixed_price'),
  target,
  price: money,
  customization,
});

/**
 * Buy `buy.quantity` from set A, get `get.quantity` from set B with `reward`.
 * select: which B items get the reward (cheapest = merchant-friendly default).
 */
const BuyXGetYAction = z.object({
  type: z.literal('buy_x_get_y'),
  buy: z.object({ filter: ItemFilterSchema.default({}), quantity: qty, label }),
  get: z.object({ filter: ItemFilterSchema.default({}), quantity: qty, label }),
  reward: RewardSchema,
  select: select.default('cheapest'),
  repeat: z.boolean().default(true),
  maxRepetitions: z.number().int().min(1).max(999).optional(),
  customization,
});

/** Highest tier reached wins. basis quantity = number of matching items; subtotal = their total. */
const TieredAction = z
  .object({
    type: z.literal('tiered'),
    target,
    basis: z.enum(['quantity', 'subtotal']),
    tiers: z.array(z.object({ min: z.number().finite().gt(0), reward: TierRewardSchema })).min(1).max(10),
    customization,
  })
  .refine((a) => a.tiers.every((t, i) => i === 0 || t.min > a.tiers[i - 1].min), {
    message: 'Tiers must be in increasing order',
    path: ['tiers'],
  })
  .refine((a) => a.basis === 'subtotal' || a.tiers.every((t) => Number.isInteger(t.min)), {
    message: 'Quantity tiers must be whole numbers',
    path: ['tiers'],
  });

/**
 * Fill every slot (each slot = a filter + quantity) and pay `price` for the set.
 * sameTeam: all items in one bundle must belong to the same club.
 */
const BundlePriceAction = z.object({
  type: z.literal('bundle_price'),
  slots: z
    .array(z.object({ filter: ItemFilterSchema, quantity: qty.default(1), label }))
    .min(1)
    .max(8),
  price: money,
  sameTeam: z.boolean().default(false),
  select: select.default('most_expensive'),
  repeat: z.boolean().default(true),
  maxRepetitions: z.number().int().min(1).max(999).optional(),
  customization,
});

/** Bulk/team orders: any group (same product, or same club) with ≥ minQuantity items gets `reward` on each. */
const TeamBundleAction = z.object({
  type: z.literal('team_bundle'),
  target,
  minQuantity: z.number().int().min(2).max(999),
  groupBy: z.enum(['product', 'club', 'none']).default('product'),
  reward: ItemRewardSchema,
  customization,
});

/** Gift lines are added to the bag by the storefront and made free by this action. */
const FreeGiftAction = z.object({
  type: z.literal('free_gift'),
  productId: z.string().trim().min(1),
  variantId: z.string().trim().min(1).optional(),
  quantity: qty.default(1),
  label,
});

const FreeShippingAction = z.object({
  type: z.literal('free_shipping'),
  maxAmount: positiveMoney.optional(),
});

/** Makes printing / patches free on matching items (e.g. "free name & number this week"). */
const FreeCustomizationAction = z.object({
  type: z.literal('free_customization'),
  target,
  kinds: z.array(z.enum(CUSTOMIZATION_KINDS)).min(1).default(['name_number', 'patch']),
});

export const ActionSchema = z.discriminatedUnion('type', [
  PercentageOffAction,
  FixedOffAction,
  FixedPriceAction,
  BuyXGetYAction,
  TieredAction,
  BundlePriceAction,
  TeamBundleAction,
  FreeGiftAction,
  FreeShippingAction,
  FreeCustomizationAction,
]);
export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action['type'];

// ============================================================================ promotion
const isoDate = z.iso.datetime({ offset: true });
const CODE_RE = /^[A-Za-z0-9%_-]{2,40}$/;

/** What the admin builder edits and the API saves (DB columns except id/timestamps). */
export const PromotionInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    description: z.string().trim().max(1000).nullish(),
    badge_text: z.string().trim().max(60).nullish(),
    is_active: z.boolean().default(true),
    priority: z.number().int().min(-1000).max(1000).default(0),
    trigger: z.enum(['code', 'automatic']),
    code: z
      .string()
      .trim()
      .regex(CODE_RE, 'Codes are 2–40 letters, digits, %, _ or -')
      .transform((c) => c.toUpperCase())
      .nullish(),
    starts_at: isoDate.nullish(),
    ends_at: isoDate.nullish(),
    usage_limit_total: z.number().int().min(1).nullish(),
    usage_limit_per_customer: z.number().int().min(1).nullish(),
    stackable: z.boolean().default(false),
    max_discount_amount: positiveMoney.nullish(),
    conditions: z.array(ConditionSchema).max(20).default([]),
    actions: z.array(ActionSchema).min(1, 'Add at least one reward').max(10),
  })
  .superRefine((p, ctx) => {
    if (p.trigger === 'code' && !p.code) {
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'A code is required for code promotions' });
    }
    if (p.trigger === 'automatic' && p.code) {
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'Automatic promotions have no code' });
    }
    if (p.starts_at && p.ends_at && new Date(p.starts_at) >= new Date(p.ends_at)) {
      ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'End must be after start' });
    }
  });
export type PromotionInput = z.infer<typeof PromotionInputSchema>;
/** Input shape before defaults are applied (what a form may hold). */
export type PromotionDraft = z.input<typeof PromotionInputSchema>;

/** A stored promotion (DB row, rules validated). */
export type PromotionRecord = PromotionInput & {
  id: string;
  schema_version: number;
  created_at?: string;
  updated_at?: string;
};

/** Validates a DB row. Returns null (and the issues) for rows that no longer parse. */
export function parsePromotionRow(row: Record<string, unknown>):
  | { ok: true; promotion: PromotionRecord }
  | { ok: false; error: z.ZodError } {
  const parsed = PromotionInputSchema.safeParse({
    ...row,
    max_discount_amount: row.max_discount_amount == null ? null : Number(row.max_discount_amount),
  });
  if (!parsed.success) return { ok: false, error: parsed.error };
  return {
    ok: true,
    promotion: {
      ...parsed.data,
      id: String(row.id),
      schema_version: Number(row.schema_version ?? SCHEMA_VERSION),
      created_at: row.created_at as string | undefined,
      updated_at: row.updated_at as string | undefined,
    },
  };
}

/** Form-side (pre-default) shapes for the builder. */
export type ActionDraft = z.input<typeof ActionSchema>;
export type ConditionDraft = z.input<typeof ConditionSchema>;
export type LeafConditionDraft = z.input<typeof LeafConditionSchema>;
