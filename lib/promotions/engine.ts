/**
 * Promotion engine — pure, deterministic, no I/O.
 *
 *   applyPromotions(cart, customer, promotions, options) → PromotionResult
 *
 * The server runs this for the cart preview AND again when the order is created;
 * prices and promotions are always loaded from the database, never taken from the
 * browser.
 *
 * How it works
 * ------------
 * 1. Each cart line is expanded into units (one per quantity). A unit has a base
 *    part (the item) and customisation parts (name/number, patches), each tracked
 *    in integer cents as "remaining price".
 * 2. Each candidate promotion is checked: active, dates, usage limits, code,
 *    conditions. Failures carry a customer-readable reason.
 * 3. Stacking: every non-stackable promo is a scenario on its own; all stackable
 *    promos together (in priority order) are one more scenario. The scenario that
 *    saves the customer the most wins (ties: the entered code, then priority).
 * 4. Inside a scenario, promos run in priority order, each on what is left of the
 *    prices after the previous ones; actions inside a promo run in order. Nothing
 *    can go below zero because only remaining cents can be discounted.
 * 5. Every discount is recorded per unit and per promo, then summed per line. The
 *    per-line totals always add up exactly to the order discount (largest-remainder
 *    rounding), so a partial refund can use line_total / quantity.
 */
import type {
  Action,
  Condition,
  CustomizationMode,
  ItemFilter,
  LeafCondition,
  PromotionInput,
  Reward,
} from './schema';
import { matchesFilter, type ItemAttributes } from './filter';
import { distribute, formatCents, fromCents, roundShares, toCents } from './money';
import { describeFilter, describeReward, describeSchedule, type NameLookup } from './summary';

// ============================================================================ public types

export type CustomizationKind = 'name_number' | 'patch';

export interface CartCustomization {
  kind: CustomizationKind;
  /** Per-unit price in dollars. */
  price: number;
  label?: string;
}

export interface EngineCartLine {
  lineId: string;
  quantity: number;
  /** Item attributes incl. productId, variantId and base unitPrice (dollars, no customisation). */
  attrs: ItemAttributes;
  /** Per-unit priced add-ons. */
  customizations?: CartCustomization[];
  /** Line added by the storefront as a free gift. Charged normally unless a free_gift action claims it. */
  isGift?: boolean;
}

export interface EngineCustomer {
  userId: string | null;
  email: string | null;
  isLoggedIn: boolean;
  /** Previous (non-cancelled) orders. */
  ordersCount: number;
}

export interface EnginePromotion extends PromotionInput {
  id: string;
  /** Active redemptions so far (filled by the server). */
  usage?: { total: number; customer: number };
}

export interface EngineOptions {
  /** The code the customer entered, if any. */
  code?: string | null;
  now?: Date;
  /** Shipping fee in dollars. */
  shipping?: number;
  /** "Complete the bundle" hints are shown when at most this many items are missing. Default 1. */
  nearMissMaxItems?: number;
  /** Subtotal hints are shown when the gap is at most this share of the threshold. Default 0.25. */
  nearMissSubtotalRatio?: number;
  names?: NameLookup;
}

export interface LineDiscount {
  lineId: string;
  quantity: number;
  subtotal: number;
  discount: number;
  total: number;
  allocations: { promotionId: string; amount: number }[];
}

export interface AppliedPromotion {
  id: string;
  name: string;
  code: string | null;
  trigger: 'code' | 'automatic';
  /** Item discount (sum over lines). */
  discount: number;
  shippingDiscount: number;
}

export interface RejectedPromotion {
  id: string;
  name: string;
  code: string | null;
  reason: string;
}

export interface NearMiss {
  promotionId: string;
  promotionName: string;
  text: string;
  missingQuantity?: number;
  filter?: ItemFilter;
  missingAmount?: number;
}

export interface GiftSuggestion {
  promotionId: string;
  productId: string;
  variantId?: string;
  quantity: number;
}

export interface PromotionMessage {
  kind: 'success' | 'error' | 'info';
  text: string;
  promotionId?: string;
}

export interface PromotionResult {
  subtotal: number;
  /** Total item discount; always equals the sum of lineDiscounts[].discount. */
  cartDiscount: number;
  shipping: number;
  shippingDiscount: number;
  total: number;
  lineDiscounts: LineDiscount[];
  appliedPromos: AppliedPromotion[];
  rejectedPromos: RejectedPromotion[];
  code: { code: string; ok: boolean; reason?: string; promotionId?: string } | null;
  messages: PromotionMessage[];
  nearMisses: NearMiss[];
  gifts: GiftSuggestion[];
  /** Gift lines no applied promo covers (charged at full price; the storefront should remove them). */
  orphanGiftLineIds: string[];
}

// ============================================================================ internals

interface Unit {
  uid: number;
  lineIndex: number;
  attrs: ItemAttributes;
  isGift: boolean;
  baseOrig: number;
  customOrig: number[];
  customKinds: CustomizationKind[];
}

interface State {
  base: number[];
  custom: number[][];
  shipping: number;
}

type Ledger = State; // same shape, holds discounted cents

interface Ctx {
  promo: EnginePromotion;
  units: Unit[];
  /** Non-gift units this promo may count/discount (excludes ignore_items matches). */
  pool: Unit[];
  state: State;
  consumed: Set<number>;
  claimedGifts: Set<number>;
  nearMisses: NearMiss[];
  gifts: GiftSuggestion[];
  opts: Required<Pick<EngineOptions, 'nearMissMaxItems' | 'nearMissSubtotalRatio'>> & { names: NameLookup };
}

const cloneState = (s: State): State => ({ base: [...s.base], custom: s.custom.map((c) => [...c]), shipping: s.shipping });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const unitOrig = (u: Unit) => u.baseOrig + sum(u.customOrig);
const normCode = (c: string | null | undefined) => (c ?? '').trim().toUpperCase();
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

function expand(cart: EngineCartLine[]): Unit[] {
  const units: Unit[] = [];
  cart.forEach((line, lineIndex) => {
    const q = Math.max(0, Math.floor(line.quantity));
    const custom = line.customizations ?? [];
    for (let i = 0; i < q; i++) {
      units.push({
        uid: units.length,
        lineIndex,
        attrs: line.attrs,
        isGift: !!line.isGift,
        baseOrig: Math.max(0, toCents(line.attrs.unitPrice)),
        customOrig: custom.map((c) => Math.max(0, toCents(c.price))),
        customKinds: custom.map((c) => c.kind),
      });
    }
  });
  return units;
}

function eligible(u: Unit, mode: CustomizationMode, s: State): number {
  return mode === 'include' ? s.base[u.uid] + sum(s.custom[u.uid]) : s.base[u.uid];
}

function sortPref(units: Unit[], select: 'cheapest' | 'most_expensive', mode: CustomizationMode, s: State): Unit[] {
  const dir = select === 'cheapest' ? 1 : -1;
  return [...units].sort((a, b) => dir * (eligible(a, mode, s) - eligible(b, mode, s)) || a.uid - b.uid);
}

function rewardShare(r: Reward, elig: number): number {
  switch (r.type) {
    case 'free':
      return elig;
    case 'percent_off':
      return (elig * r.percent) / 100;
    case 'amount_off':
      return Math.min(toCents(r.amount), elig);
    case 'fixed_price':
      return Math.max(0, elig - toCents(r.price));
  }
}

/**
 * Applies exact per-unit shares (in cents) for one action: rounds them as a group,
 * takes them from the unit's eligible parts, and for mode 'free' also zeroes the
 * customisation of every affected unit.
 */
function applyShares(ctx: Ctx, mode: CustomizationMode, shares: Map<number, number>, affected: Iterable<number> = shares.keys()) {
  const s = ctx.state;
  const uids = [...shares.keys()];
  const rounded = roundShares(
    uids.map((uid) => Math.min(shares.get(uid)!, eligible(ctx.units[uid], mode, s))),
  );
  uids.forEach((uid, i) => {
    let amt = rounded[i];
    if (amt <= 0) return;
    if (mode === 'include') {
      const parts = distribute(amt, [s.base[uid], ...s.custom[uid]]);
      s.base[uid] -= parts[0];
      s.custom[uid] = s.custom[uid].map((c, j) => c - parts[j + 1]);
    } else {
      amt = Math.min(amt, s.base[uid]);
      s.base[uid] -= amt;
    }
  });
  if (mode === 'free') {
    for (const uid of affected) s.custom[uid] = s.custom[uid].map(() => 0);
  }
}

const matching = (units: Unit[], f: ItemFilter | undefined) => units.filter((u) => matchesFilter(u.attrs, f));

/** Filter description for customer messages: "Kits in size XS", not "any Kits in size XS". */
const itemName = (f: ItemFilter | undefined, names: NameLookup) => describeFilter(f, names).replace(/^any /, '');

function addNearMiss(ctx: Ctx, nm: NearMissDraft) {
  ctx.nearMisses.push({ promotionId: ctx.promo.id, promotionName: ctx.promo.name, ...nm });
}

// ============================================================================ actions

function runAction(ctx: Ctx, a: Action) {
  switch (a.type) {
    case 'percentage_off': {
      const units = matching(ctx.pool, a.target);
      applyShares(ctx, a.customization, new Map(units.map((u) => [u.uid, (eligible(u, a.customization, ctx.state) * a.percent) / 100])));
      return;
    }

    case 'fixed_off': {
      const units = matching(ctx.pool, a.target);
      const amount = toCents(a.amount);
      if (a.scope === 'per_item') {
        applyShares(ctx, a.customization, new Map(units.map((u) => [u.uid, Math.min(amount, eligible(u, a.customization, ctx.state))])));
      } else {
        const eligs = units.map((u) => eligible(u, a.customization, ctx.state));
        const parts = distribute(amount, eligs);
        applyShares(ctx, a.customization, new Map(units.map((u, i) => [u.uid, parts[i]])));
      }
      return;
    }

    case 'fixed_price': {
      const units = matching(ctx.pool, a.target);
      const price = toCents(a.price);
      applyShares(ctx, a.customization, new Map(units.map((u) => [u.uid, Math.max(0, eligible(u, a.customization, ctx.state) - price)])));
      return;
    }

    case 'buy_x_get_y':
      return buyXGetY(ctx, a);

    case 'tiered':
      return tiered(ctx, a);

    case 'bundle_price':
      return bundlePrice(ctx, a);

    case 'team_bundle': {
      const units = matching(ctx.pool, a.target);
      const groups = new Map<string, Unit[]>();
      for (const u of units) {
        const key = a.groupBy === 'product' ? u.attrs.productId : a.groupBy === 'club' ? u.attrs.clubId : 'all';
        if (key == null) continue;
        groups.set(key, [...(groups.get(key) ?? []), u]);
      }
      const shares = new Map<number, number>();
      for (const g of groups.values()) {
        if (g.length >= a.minQuantity) {
          for (const u of g) shares.set(u.uid, rewardShare(a.reward, eligible(u, a.customization, ctx.state)));
        } else if (a.minQuantity - g.length <= ctx.opts.nearMissMaxItems) {
          const missing = a.minQuantity - g.length;
          const filter: ItemFilter =
            a.groupBy === 'product'
              ? { productIds: [g[0].attrs.productId] }
              : a.groupBy === 'club' && g[0].attrs.clubId
                ? { ...a.target, clubIds: [g[0].attrs.clubId] }
                : a.target;
          addNearMiss(ctx, {
            text: `Add ${missing} more to unlock the team discount (${describeReward(a.reward as Reward)} each)`,
            missingQuantity: missing,
            filter,
          });
        }
      }
      applyShares(ctx, a.customization, shares);
      return;
    }

    case 'free_gift': {
      const gifts = ctx.units
        .filter(
          (u) =>
            u.isGift &&
            !ctx.claimedGifts.has(u.uid) &&
            u.attrs.productId === a.productId &&
            (!a.variantId || u.attrs.variantId === a.variantId),
        )
        .slice(0, a.quantity);
      applyShares(ctx, 'include', new Map(gifts.map((u) => [u.uid, eligible(u, 'include', ctx.state)])));
      gifts.forEach((u) => ctx.claimedGifts.add(u.uid));
      if (gifts.length < a.quantity) {
        ctx.gifts.push({ promotionId: ctx.promo.id, productId: a.productId, variantId: a.variantId, quantity: a.quantity - gifts.length });
      }
      return;
    }

    case 'free_shipping': {
      const cap = a.maxAmount != null ? toCents(a.maxAmount) : Infinity;
      ctx.state.shipping -= Math.min(ctx.state.shipping, cap);
      return;
    }

    case 'free_customization': {
      for (const u of matching(ctx.pool, a.target)) {
        ctx.state.custom[u.uid] = ctx.state.custom[u.uid].map((c, j) => (a.kinds.includes(u.customKinds[j]) ? 0 : c));
      }
      return;
    }
  }
}

function buyXGetY(ctx: Ctx, a: Extract<Action, { type: 'buy_x_get_y' }>) {
  const mode = a.customization;
  const pool = ctx.pool.filter((u) => !ctx.consumed.has(u.uid));
  const B = matching(pool, a.buy.filter);
  const G = matching(pool, a.get.filter);
  const X = a.buy.quantity;
  const Y = a.get.quantity;
  const inB = new Set(B.map((u) => u.uid));
  const unionSize = new Set([...B, ...G].map((u) => u.uid)).size;
  const maxR = a.repeat ? (a.maxRepetitions ?? Infinity) : 1;
  const upper = Math.min(maxR, Math.floor(G.length / Y), Math.floor(unionSize / (X + Y)));

  const sortedG = sortPref(G, a.select, mode, ctx.state);
  // Fallback order: reward items that cannot also serve as "buy" items first.
  const gOnlyFirst = [...sortedG.filter((u) => !inB.has(u.uid)), ...sortedG.filter((u) => inB.has(u.uid))];

  for (let r = upper; r >= 1; r--) {
    for (const order of [sortedG, gOnlyFirst]) {
      const gets = order.slice(0, r * Y);
      const getIds = new Set(gets.map((u) => u.uid));
      const buyable = B.filter((u) => !getIds.has(u.uid));
      if (buyable.length < r * X) continue;
      const buys = sortPref(buyable, 'most_expensive', mode, ctx.state).slice(0, r * X);
      applyShares(ctx, mode, new Map(gets.map((u) => [u.uid, rewardShare(a.reward, eligible(u, mode, ctx.state))])));
      [...gets, ...buys].forEach((u) => ctx.consumed.add(u.uid));
      return;
    }
  }

  // Nothing qualified: how many items are missing for one repetition?
  const bOnly = B.filter((u) => !G.includes(u)).length;
  const gOnly = G.filter((u) => !inB.has(u.uid)).length;
  const both = B.filter((u) => G.includes(u)).length;
  const addG = Math.max(0, Y - gOnly - both);
  const addB = Math.max(0, X - bOnly - both);
  const missing = Math.max(addG + addB, X + Y - (bOnly + gOnly + both));
  const present = bOnly + gOnly + both;
  if (present > 0 && missing > 0 && missing <= ctx.opts.nearMissMaxItems) {
    const suggestGet = addG > 0 || addB === 0;
    const what = suggestGet
      ? (a.get.label ?? itemName(a.get.filter, ctx.opts.names))
      : (a.buy.label ?? itemName(a.buy.filter, ctx.opts.names));
    addNearMiss(ctx, {
      text: suggestGet
        ? `Add ${missing} ${what} to get ${missing === 1 ? 'it' : 'them'} ${describeReward(a.reward)}`
        : `Add ${missing} ${what} to get ${a.get.label ?? itemName(a.get.filter, ctx.opts.names)} ${describeReward(a.reward)}`,
      missingQuantity: missing,
      filter: suggestGet ? a.get.filter : a.buy.filter,
    });
  }
}

function tiered(ctx: Ctx, a: Extract<Action, { type: 'tiered' }>) {
  const units = matching(ctx.pool, a.target);
  const measure = a.basis === 'quantity' ? units.length : sum(units.map(unitOrig));
  const threshold = (min: number) => (a.basis === 'quantity' ? min : toCents(min));
  let reachedIdx = -1;
  a.tiers.forEach((t, i) => {
    if (measure >= threshold(t.min)) reachedIdx = i;
  });

  if (reachedIdx >= 0) {
    const r = a.tiers[reachedIdx].reward;
    const eligs = units.map((u) => eligible(u, a.customization, ctx.state));
    const parts =
      r.type === 'percent_off' ? eligs.map((e) => (e * r.percent) / 100) : distribute(toCents(r.amount), eligs);
    applyShares(ctx, a.customization, new Map(units.map((u, i) => [u.uid, parts[i]])));
  }

  const next = a.tiers[reachedIdx + 1];
  if (!next) return;
  const reward = next.reward.type === 'percent_off' ? `${next.reward.percent}% off` : `${formatCents(toCents(next.reward.amount))} off`;
  const what = itemName(a.target, ctx.opts.names);
  if (a.basis === 'quantity') {
    const missing = next.min - measure;
    if (missing <= ctx.opts.nearMissMaxItems) {
      addNearMiss(ctx, { text: `Add ${missing} more ${what} to get ${reward}`, missingQuantity: missing, filter: a.target });
    }
  } else {
    const gap = toCents(next.min) - measure;
    if (gap <= toCents(next.min) * ctx.opts.nearMissSubtotalRatio) {
      addNearMiss(ctx, { text: `Spend ${formatCents(gap)} more on ${what} to get ${reward}`, missingAmount: fromCents(gap), filter: a.target });
    }
  }
}

// ---------------------------------------------------------------------------- bundles

const NODE_BUDGET = 20_000;

/** Fills every slot from `units` (no unit used twice). Returns the chosen units per slot, or null. */
function fillSlots(
  units: Unit[],
  slots: { filter: ItemFilter; quantity: number }[],
  select: 'cheapest' | 'most_expensive',
  mode: CustomizationMode,
  s: State,
): Unit[][] | null {
  const cands = slots.map((slot) => sortPref(matching(units, slot.filter), select, mode, s));
  // Most constrained slot first.
  const order = slots.map((_, i) => i).sort((a, b) => cands[a].length - cands[b].length || a - b);
  const picks: Unit[][] = slots.map(() => []);
  const used = new Set<number>();
  let nodes = 0;

  const fillSlot = (k: number): boolean => {
    if (k === order.length) return true;
    const si = order[k];
    const need = slots[si].quantity;
    const list = cands[si];
    const choose = (start: number): boolean => {
      if (++nodes > NODE_BUDGET) return false;
      if (picks[si].length === need) return fillSlot(k + 1);
      for (let i = start; i < list.length; i++) {
        const u = list[i];
        if (used.has(u.uid)) continue;
        used.add(u.uid);
        picks[si].push(u);
        if (choose(i + 1)) return true;
        picks[si].pop();
        used.delete(u.uid);
      }
      return false;
    };
    return choose(0);
  };

  return fillSlot(0) ? picks : null;
}

/** Greedy count of slot items still missing when filling from `units`. */
function missingForSlots(units: Unit[], slots: { filter: ItemFilter; quantity: number; label?: string }[]) {
  const used = new Set<number>();
  const order = slots
    .map((slot, i) => ({ i, n: matching(units, slot.filter).length }))
    .sort((a, b) => a.n - b.n || a.i - b.i);
  let missing = 0;
  let firstMissingSlot = -1;
  for (const { i } of order) {
    let need = slots[i].quantity;
    for (const u of matching(units, slots[i].filter)) {
      if (need === 0) break;
      if (used.has(u.uid)) continue;
      used.add(u.uid);
      need--;
    }
    if (need > 0 && firstMissingSlot < 0) firstMissingSlot = i;
    missing += need;
  }
  return { missing, firstMissingSlot };
}

function bundlePrice(ctx: Ctx, a: Extract<Action, { type: 'bundle_price' }>) {
  const mode = a.customization;
  const price = toCents(a.price);
  const maxR = a.repeat ? (a.maxRepetitions ?? Infinity) : 1;
  let reps = 0;

  while (reps < maxR) {
    const pool = ctx.pool.filter((u) => !ctx.consumed.has(u.uid));
    const groups = a.sameTeam ? groupByClub(pool) : [pool];
    let best: { units: Unit[]; value: number } | null = null;
    for (const g of groups) {
      const picks = fillSlots(g, a.slots, a.select, mode, ctx.state);
      if (!picks) continue;
      const units = picks.flat();
      const value = sum(units.map((u) => eligible(u, mode, ctx.state)));
      if (!best || (a.select === 'most_expensive' ? value > best.value : value < best.value)) best = { units, value };
    }
    if (!best || best.value <= price) break;

    const eligs = best.units.map((u) => eligible(u, mode, ctx.state));
    const parts = distribute(best.value - price, eligs);
    applyShares(ctx, mode, new Map(best.units.map((u, i) => [u.uid, parts[i]])));
    best.units.forEach((u) => ctx.consumed.add(u.uid));
    reps++;
  }

  if (reps > 0) return;

  // Near miss: the group closest to a full bundle.
  const pool = ctx.pool.filter((u) => !ctx.consumed.has(u.uid));
  const total = sum(a.slots.map((s) => s.quantity));
  const candidates = a.sameTeam ? groupByClub(pool).map((g) => ({ g, club: g[0]?.attrs.clubId ?? null })) : [{ g: pool, club: null }];
  let best: { missing: number; slot: number; club: string | null } | null = null;
  for (const { g, club } of candidates) {
    const { missing, firstMissingSlot } = missingForSlots(g, a.slots);
    if (!best || missing < best.missing) best = { missing, slot: firstMissingSlot, club };
  }
  if (best && best.missing > 0 && best.missing < total && best.missing <= ctx.opts.nearMissMaxItems) {
    const slot = a.slots[best.slot];
    const filter: ItemFilter = best.club ? { ...slot.filter, clubIds: [best.club] } : slot.filter;
    const what = slot.label ?? itemName(slot.filter, ctx.opts.names);
    addNearMiss(ctx, {
      text: `Add ${best.missing === 1 ? '' : `${best.missing} × `}${what}${best.club && a.sameTeam ? ' from the same team' : ''} to complete the bundle for ${formatCents(price)}`,
      missingQuantity: best.missing,
      filter,
    });
  }
}

function groupByClub(units: Unit[]): Unit[][] {
  const m = new Map<string, Unit[]>();
  for (const u of units) {
    if (!u.attrs.clubId) continue;
    m.set(u.attrs.clubId, [...(m.get(u.attrs.clubId) ?? []), u]);
  }
  return [...m.values()];
}

// ============================================================================ conditions

type NearMissDraft = Omit<NearMiss, 'promotionId' | 'promotionName'>;
type CondResult = { ok: true } | { ok: false; reason: string; nearMiss?: NearMissDraft };

const DAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function localDayMinutes(now: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: DAY_INDEX[get('weekday')] ?? 0, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}

const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

function checkLeaf(
  c: LeafCondition,
  units: Unit[],
  customer: EngineCustomer,
  now: Date,
  opts: Ctx['opts'],
): CondResult {
  const fail = (reason: string, nearMiss?: NearMissDraft): CondResult => ({
    ok: false,
    reason: c.message ?? reason,
    nearMiss,
  });

  switch (c.type) {
    case 'cart_subtotal': {
      const total = sum(matching(units, c.filter).map(unitOrig));
      const on = c.filter ? ` on ${c.label ?? itemName(c.filter, opts.names)}` : '';
      if (c.min != null && total < toCents(c.min)) {
        const gap = toCents(c.min) - total;
        return fail(
          c.filter ? `Spend at least ${formatCents(toCents(c.min))}${on} to use this offer` : `Minimum order is ${formatCents(toCents(c.min))}`,
          gap <= toCents(c.min) * opts.nearMissSubtotalRatio
            ? { text: `Spend ${formatCents(gap)} more${on} to unlock this offer`, missingAmount: fromCents(gap), filter: c.filter }
            : undefined,
        );
      }
      if (c.max != null && total > toCents(c.max)) return fail(`Only valid on orders up to ${formatCents(toCents(c.max))}${on}`);
      return { ok: true };
    }
    case 'cart_quantity': {
      const n = matching(units, c.filter).length;
      const what = c.filter ? (c.label ?? itemName(c.filter, opts.names)) : 'items';
      if (c.min != null && n < c.min) {
        const missing = c.min - n;
        return fail(
          `Requires at least ${c.min} ${what} in your bag`,
          missing <= opts.nearMissMaxItems ? { text: `Add ${missing} more ${what} to unlock this offer`, missingQuantity: missing, filter: c.filter } : undefined,
        );
      }
      if (c.max != null && n > c.max) return fail(`Only valid for up to ${c.max} ${what}`);
      return { ok: true };
    }
    case 'contains': {
      const n = matching(units, c.filter).length;
      const what = c.label ?? itemName(c.filter, opts.names);
      if (n >= c.minQuantity) return { ok: true };
      const missing = c.minQuantity - n;
      return fail(
        `Requires ${c.minQuantity} × ${what} in your bag`,
        missing <= opts.nearMissMaxItems ? { text: `Add ${missing} ${what} to unlock this offer`, missingQuantity: missing, filter: c.filter } : undefined,
      );
    }
    case 'excludes':
      // ignore_items is handled before conditions run; block_cart:
      if (c.mode === 'block_cart' && matching(units, c.filter).length > 0) {
        return fail(`Not valid with ${c.label ?? itemName(c.filter, opts.names)} in your bag`);
      }
      return { ok: true };
    case 'first_order_only':
      return customer.ordersCount === 0 ? { ok: true } : fail('Only valid on your first order');
    case 'logged_in_only':
      return customer.isLoggedIn ? { ok: true } : fail('Sign in to use this offer');
    case 'customer_in': {
      const byId = !!customer.userId && (c.userIds ?? []).includes(customer.userId);
      const email = (customer.email ?? '').trim().toLowerCase();
      const byEmail = !!email && (c.emails ?? []).includes(email);
      return byId || byEmail ? { ok: true } : fail("This offer isn't available for your account");
    }
    case 'min_orders_count':
      return customer.ordersCount >= c.min ? { ok: true } : fail(`Available after ${c.min} ${plural(c.min, 'order')}`);
    case 'schedule': {
      let local: { day: number; minutes: number };
      try {
        local = localDayMinutes(now, c.timezone);
      } catch {
        return fail('This offer is not available right now');
      }
      const dayOk = !c.days?.length || c.days.includes(local.day);
      let timeOk = true;
      if (c.startTime && c.endTime) {
        const start = hm(c.startTime);
        const end = hm(c.endTime);
        timeOk = start <= end ? local.minutes >= start && local.minutes < end : local.minutes >= start || local.minutes < end;
      }
      if (dayOk && timeOk) return { ok: true };
      const desc = describeSchedule(c).replace(/^valid/, 'Only valid');
      return fail(desc);
    }
  }
}

function checkCondition(c: Condition, units: Unit[], customer: EngineCustomer, now: Date, opts: Ctx['opts']): CondResult {
  if (c.type !== 'any_of') return checkLeaf(c, units, customer, now, opts);
  const results = c.conditions.map((x) => checkLeaf(x, units, customer, now, opts));
  if (results.some((r) => r.ok)) return { ok: true };
  const failures = results.filter((r): r is Extract<CondResult, { ok: false }> => !r.ok);
  const nearMiss = failures
    .map((f) => f.nearMiss)
    .filter((n) => !!n)
    .sort((a, b) => (a!.missingQuantity ?? Infinity) - (b!.missingQuantity ?? Infinity))[0];
  return { ok: false, reason: c.message ?? failures[0].reason, nearMiss };
}

function checkPromotionWindow(p: EnginePromotion, now: Date): string | null {
  const isCode = p.trigger === 'code';
  if (!p.is_active) return isCode ? 'This code is no longer active' : 'This offer is not active';
  if (p.starts_at && new Date(p.starts_at) > now) return isCode ? "This code isn't active yet" : 'This offer has not started yet';
  if (p.ends_at && new Date(p.ends_at) <= now) return isCode ? 'This code has expired' : 'This offer has ended';
  if (p.usage_limit_total != null && (p.usage?.total ?? 0) >= p.usage_limit_total) {
    return isCode ? 'This code has reached its usage limit' : 'This offer is no longer available';
  }
  if (p.usage_limit_per_customer != null && (p.usage?.customer ?? 0) >= p.usage_limit_per_customer) {
    return isCode ? "You've already used this code" : "You've already used this offer";
  }
  return null;
}

// ============================================================================ main

interface Entry {
  promo: EnginePromotion;
  ignored: Set<number>;
  ignoredLabels: string[];
}

interface ScenarioResult {
  state: State;
  ledgers: Map<string, Ledger>;
  applied: Entry[];
  zero: { entry: Entry; reason: string }[];
  nearMisses: NearMiss[];
  gifts: GiftSuggestion[];
  claimedGifts: Set<number>;
  score: number;
}

export function applyPromotions(
  cart: EngineCartLine[],
  customer: EngineCustomer,
  promotions: EnginePromotion[],
  options: EngineOptions = {},
): PromotionResult {
  const now = options.now ?? new Date();
  const opts: Ctx['opts'] = {
    nearMissMaxItems: options.nearMissMaxItems ?? 1,
    nearMissSubtotalRatio: options.nearMissSubtotalRatio ?? 0.25,
    names: options.names ?? {},
  };
  const code = normCode(options.code);
  const units = expand(cart);
  const initial: State = {
    base: units.map((u) => u.baseOrig),
    custom: units.map((u) => [...u.customOrig]),
    shipping: Math.max(0, toCents(options.shipping ?? 0)),
  };

  // ------------------------------------------------------------ candidates
  const candidates = promotions
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.trigger === 'automatic' || (!!code && normCode(p.code) === code))
    .sort((a, b) => b.p.priority - a.p.priority || a.i - b.i)
    .map(({ p }) => p);

  const codePromo = code ? candidates.find((p) => p.trigger === 'code') ?? null : null;
  const rejected: RejectedPromotion[] = [];
  const preNearMisses: NearMiss[] = [];
  const entries: Entry[] = [];
  const nonGift = units.filter((u) => !u.isGift);

  for (const p of candidates) {
    const reject = (reason: string) => rejected.push({ id: p.id, name: p.name, code: p.code ?? null, reason });
    const windowReason = checkPromotionWindow(p, now);
    if (windowReason) {
      reject(windowReason);
      continue;
    }

    // excludes / ignore_items: drop matching units for this promo
    const ignored = new Set<number>();
    const ignoredLabels: string[] = [];
    for (const c of p.conditions) {
      if (c.type === 'excludes' && c.mode === 'ignore_items') {
        const hit = matching(nonGift, c.filter);
        hit.forEach((u) => ignored.add(u.uid));
        if (hit.length) ignoredLabels.push(c.message ?? `Not valid on ${c.label ?? itemName(c.filter, opts.names)}`);
      }
    }
    const counted = nonGift.filter((u) => !ignored.has(u.uid));

    const failures = p.conditions
      .map((c) => checkCondition(c, counted, customer, now, opts))
      .filter((r): r is Extract<CondResult, { ok: false }> => !r.ok);
    if (failures.length) {
      reject(failures[0].reason);
      if (failures.length === 1 && failures[0].nearMiss) {
        preNearMisses.push({ promotionId: p.id, promotionName: p.name, ...failures[0].nearMiss });
      }
      continue;
    }
    entries.push({ promo: p, ignored, ignoredLabels });
  }

  // ------------------------------------------------------------ scenarios
  const runScenario = (list: Entry[]): ScenarioResult => {
    let state = cloneState(initial);
    const ledgers = new Map<string, Ledger>();
    const applied: Entry[] = [];
    const zero: ScenarioResult['zero'] = [];
    const nearMisses: NearMiss[] = [];
    const gifts: GiftSuggestion[] = [];
    let claimedGifts = new Set<number>();
    let score = 0;

    for (const entry of list) {
      const ctx: Ctx = {
        promo: entry.promo,
        units,
        pool: nonGift.filter((u) => !entry.ignored.has(u.uid)),
        state: cloneState(state),
        consumed: new Set(),
        claimedGifts: new Set(claimedGifts),
        nearMisses: [],
        gifts: [],
        opts,
      };
      for (const action of entry.promo.actions) runAction(ctx, action);

      const ledger: Ledger = {
        base: state.base.map((b, i) => b - ctx.state.base[i]),
        custom: state.custom.map((c, i) => c.map((x, j) => x - ctx.state.custom[i][j])),
        shipping: state.shipping - ctx.state.shipping,
      };

      // per-promo cap (items only)
      const cap = entry.promo.max_discount_amount != null ? toCents(entry.promo.max_discount_amount) : null;
      const itemTotal = sum(ledger.base) + sum(ledger.custom.map(sum));
      if (cap != null && itemTotal > cap) {
        const flat = [...ledger.base, ...ledger.custom.flat()];
        const scaled = distribute(cap, flat);
        let k = 0;
        ledger.base = ledger.base.map(() => scaled[k++]);
        ledger.custom = ledger.custom.map((c) => c.map(() => scaled[k++]));
      }

      const discounted = sum(ledger.base) + sum(ledger.custom.map(sum)) + ledger.shipping;
      const newGifts = ctx.claimedGifts.size > claimedGifts.size;
      nearMisses.push(...ctx.nearMisses);

      if (discounted > 0 || newGifts || ctx.gifts.length > 0) {
        state = {
          base: state.base.map((b, i) => b - ledger.base[i]),
          custom: state.custom.map((c, i) => c.map((x, j) => x - ledger.custom[i][j])),
          shipping: state.shipping - ledger.shipping,
        };
        ledgers.set(entry.promo.id, ledger);
        applied.push(entry);
        gifts.push(...ctx.gifts);
        claimedGifts = ctx.claimedGifts;
        score += discounted;
      } else {
        zero.push({
          entry,
          reason: entry.ignoredLabels[0] ?? 'No items in your bag qualify for this offer',
        });
      }
    }
    return { state, ledgers, applied, zero, nearMisses, gifts, claimedGifts, score };
  };

  const stackables = entries.filter((e) => e.promo.stackable);
  const scenarioLists: Entry[][] = [
    ...(stackables.length ? [stackables] : []),
    ...entries.filter((e) => !e.promo.stackable).map((e) => [e]),
  ];
  const scenarios = scenarioLists.map(runScenario);

  const hasCode = (s: ScenarioResult) => !!codePromo && s.applied.some((e) => e.promo.id === codePromo.id);
  const topPriority = (s: ScenarioResult) => Math.max(-Infinity, ...s.applied.map((e) => e.promo.priority));
  let chosen: ScenarioResult = scenarios.length ? scenarios[0] : runScenario([]);
  for (const s of scenarios.slice(1)) {
    if (
      s.score > chosen.score ||
      (s.score === chosen.score && hasCode(s) && !hasCode(chosen)) ||
      (s.score === chosen.score && hasCode(s) === hasCode(chosen) && topPriority(s) > topPriority(chosen))
    ) {
      chosen = s;
    }
  }

  // ------------------------------------------------------------ rejections from scenario choice
  const appliedIds = new Set(chosen.applied.map((e) => e.promo.id));
  const winnerNames = chosen.applied.map((e) => `"${e.promo.name}"`).join(', ');
  for (const z of chosen.zero) {
    rejected.push({ id: z.entry.promo.id, name: z.entry.promo.name, code: z.entry.promo.code ?? null, reason: z.reason });
  }
  const chosenZeroIds = new Set(chosen.zero.map((z) => z.entry.promo.id));
  for (const e of entries) {
    if (appliedIds.has(e.promo.id) || chosenZeroIds.has(e.promo.id)) continue;
    // Not part of the winning scenario: either it was blocked by a non-stackable winner,
    // or it was non-stackable and lost. Find its own result for a precise reason.
    const own = scenarios.find((s) => s.applied.some((x) => x.promo.id === e.promo.id) || s.zero.some((x) => x.entry.promo.id === e.promo.id));
    const ownZero = own?.zero.find((x) => x.entry.promo.id === e.promo.id);
    rejected.push({
      id: e.promo.id,
      name: e.promo.name,
      code: e.promo.code ?? null,
      reason: ownZero
        ? ownZero.reason
        : winnerNames
          ? `Can't be combined with ${winnerNames}. We applied the better offer.`
          : 'No items in your bag qualify for this offer',
    });
  }

  // ------------------------------------------------------------ assemble
  const lineDiscounts: LineDiscount[] = cart.map((line) => ({
    lineId: line.lineId,
    quantity: Math.max(0, Math.floor(line.quantity)),
    subtotal: 0,
    discount: 0,
    total: 0,
    allocations: [],
  }));
  const lineSub = cart.map(() => 0);
  const lineDisc = cart.map(() => 0);
  for (const u of units) lineSub[u.lineIndex] += unitOrig(u);

  const appliedPromos: AppliedPromotion[] = [];
  for (const e of chosen.applied) {
    const ledger = chosen.ledgers.get(e.promo.id)!;
    const perLine = cart.map(() => 0);
    for (const u of units) perLine[u.lineIndex] += ledger.base[u.uid] + sum(ledger.custom[u.uid]);
    perLine.forEach((amt, li) => {
      if (amt > 0) {
        lineDiscounts[li].allocations.push({ promotionId: e.promo.id, amount: fromCents(amt) });
        lineDisc[li] += amt;
      }
    });
    appliedPromos.push({
      id: e.promo.id,
      name: e.promo.name,
      code: e.promo.code ?? null,
      trigger: e.promo.trigger,
      discount: fromCents(sum(perLine)),
      shippingDiscount: fromCents(ledger.shipping),
    });
  }
  lineDiscounts.forEach((l, i) => {
    l.subtotal = fromCents(lineSub[i]);
    l.discount = fromCents(lineDisc[i]);
    l.total = fromCents(lineSub[i] - lineDisc[i]);
  });

  const subtotalC = sum(lineSub);
  const discountC = sum(lineDisc);
  const shippingDiscC = initial.shipping - chosen.state.shipping;

  // code status
  let codeStatus: PromotionResult['code'] = null;
  if (code) {
    if (!codePromo) codeStatus = { code, ok: false, reason: 'Invalid promo code' };
    else if (appliedIds.has(codePromo.id)) codeStatus = { code, ok: true, promotionId: codePromo.id };
    else {
      const r = rejected.find((x) => x.id === codePromo.id);
      codeStatus = { code, ok: false, reason: r?.reason ?? 'This code cannot be applied', promotionId: codePromo.id };
    }
  }

  // messages
  const messages: PromotionMessage[] = [];
  if (codeStatus && !codeStatus.ok) messages.push({ kind: 'error', text: codeStatus.reason!, promotionId: codeStatus.promotionId });
  for (const a of appliedPromos) {
    const parts: string[] = [];
    if (a.discount > 0) parts.push(`−${formatCents(toCents(a.discount))}`);
    if (a.shippingDiscount > 0) parts.push('free shipping');
    if (!parts.length) parts.push('free gift');
    messages.push({ kind: 'success', text: `${a.name}: ${parts.join(', ')}`, promotionId: a.id });
  }

  // near misses: one per promotion, from promos that did not apply (or next tiers)
  const nearMisses: NearMiss[] = [];
  const seen = new Set<string>();
  for (const nm of [...chosen.nearMisses, ...preNearMisses]) {
    if (seen.has(nm.promotionId)) continue;
    seen.add(nm.promotionId);
    nearMisses.push(nm);
  }
  for (const nm of nearMisses) messages.push({ kind: 'info', text: nm.text, promotionId: nm.promotionId });

  const orphanGiftLineIds = [
    ...new Set(units.filter((u) => u.isGift && !chosen.claimedGifts.has(u.uid)).map((u) => cart[u.lineIndex].lineId)),
  ];

  return {
    subtotal: fromCents(subtotalC),
    cartDiscount: fromCents(discountC),
    shipping: fromCents(initial.shipping),
    shippingDiscount: fromCents(shippingDiscC),
    total: fromCents(Math.max(0, subtotalC - discountC + initial.shipping - shippingDiscC)),
    lineDiscounts,
    appliedPromos,
    rejectedPromos: rejected,
    code: codeStatus,
    messages,
    nearMisses,
    gifts: chosen.gifts,
    orphanGiftLineIds,
  };
}
