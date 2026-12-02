/**
 * Pure helpers shared by the pricing endpoint and checkout: parse the bag the browser
 * sends, turn it into engine lines from catalog rows, and shape the engine result
 * into what the storefront shows / what the order stores. No DB access here.
 */
import type { CatalogProduct, CatalogVariant } from './catalog';
import { toItemAttributes, variantPrice } from './catalog';
import type { EngineCartLine, PromotionResult } from './engine';
import { formatMoney } from './money';
import type { ItemFilter } from './schema';

export const SHIPPING_FEE = 4;
/** Name & number printing, charged per unit on top of the item. */
export const PRINT_PRICE = 5;
export const DEFAULT_POINTS = 20;
export const MAX_LINES = 50;

export interface CartLineInput {
  lineId: string;
  productId: string;
  variantId: string;
  quantity: number;
  title: string;
  isGift: boolean;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Validates the browser's bag. Returns an error message for unusable input. */
export function parseCartLines(raw: unknown): { lines: CartLineInput[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Your bag is empty' };
  const lines = raw.slice(0, MAX_LINES).map((l: Record<string, unknown>) => ({
    lineId: str(l?.lineId, 300),
    productId: str(String(l?.productId ?? ''), 50),
    variantId: l?.variantId == null ? '' : String(l.variantId).slice(0, 50),
    quantity: Math.min(99, Math.max(1, Math.floor(Number(l?.quantity)) || 1)),
    title: str(l?.title, 300),
    isGift: l?.isGift === true,
  }));
  if (lines.some((l) => !l.productId || !l.variantId || !l.lineId)) {
    return { error: 'Some items in your bag need updating. Please clear your cart and re-add them.' };
  }
  return { lines };
}

/** Printed lines carry "-PRINT-<name>-<number>" in their id (product page convention). */
export const printTextOf = (lineId: string) => (lineId.includes('-PRINT-') ? lineId.split('-PRINT-')[1] ?? '' : '');

export interface ResolvedLine extends CartLineInput {
  product: CatalogProduct;
  variant: CatalogVariant | null;
  size: string | null;
  printText: string;
  /** Item price without printing. */
  basePrice: number;
  /** Printing per unit (0 when not printed). */
  printPrice: number;
  /** What the bag shows per unit: item + printing. */
  unitPrice: number;
  points: number;
}

/** Matches lines to catalog rows. Errors mean the bag must be reviewed (item gone / out of stock). */
export function resolveLines(
  lines: CartLineInput[],
  products: Map<string, CatalogProduct & { loyalty_points_earned?: number | null }>,
  variants: Map<string, CatalogVariant>,
): { lines: ResolvedLine[] } | { error: string } {
  const out: ResolvedLine[] = [];
  for (const l of lines) {
    const product = products.get(l.productId);
    if (!product) return { error: 'An item in your bag is no longer available. Please review your cart.' };
    if (product.in_stock === false) return { error: `Out of stock: ${product.title}` };
    let variant: CatalogVariant | null = null;
    if (!l.variantId.startsWith('fallback-')) {
      variant = variants.get(l.variantId) ?? null;
      if (!variant || String(variant.product_id) !== l.productId) {
        return { error: 'An item in your bag is no longer available. Please review your cart.' };
      }
    }
    const printText = printTextOf(l.lineId);
    const basePrice = variantPrice(product, variant);
    const printPrice = printText ? PRINT_PRICE : 0;
    const pts = Number(product.loyalty_points_earned) > 0 ? Number(product.loyalty_points_earned) : DEFAULT_POINTS;
    out.push({
      ...l,
      product,
      variant,
      size: variant?.size ?? null,
      printText,
      basePrice,
      printPrice,
      unitPrice: Math.round((basePrice + printPrice) * 100) / 100,
      points: pts * l.quantity,
    });
  }
  return { lines: out };
}

export function toEngineLines(lines: ResolvedLine[]): EngineCartLine[] {
  return lines.map((l) => ({
    lineId: l.lineId,
    quantity: l.quantity,
    isGift: l.isGift,
    attrs: toItemAttributes(l.product, l.variant),
    customizations: l.printPrice ? [{ kind: 'name_number', price: l.printPrice, label: l.printText }] : [],
  }));
}

// ------------------------------------------------------------------------------------ response

export interface PricedLineView {
  lineId: string;
  unitPrice: number;
  subtotal: number;
  discount: number;
  total: number;
  /** Names of the promotions that discounted this line. */
  promotions: string[];
}

export interface PricingView {
  subtotal: number;
  discount: number;
  shipping: number;
  shippingDiscount: number;
  total: number;
  lines: PricedLineView[];
  code: { code: string; ok: boolean; reason?: string } | null;
  applied: { name: string; code: string | null; discount: number; shippingDiscount: number; text: string }[];
  messages: { kind: 'success' | 'error' | 'info'; text: string }[];
  nearMisses: { text: string; promotionName: string; filter?: ItemFilter; missingQuantity?: number; missingAmount?: number }[];
  gifts: { productId: string; variantId?: string; quantity: number; promotionName: string }[];
  orphanGiftLineIds: string[];
}

export function toPricingView(lines: ResolvedLine[], r: PromotionResult): PricingView {
  const byLine = new Map(r.lineDiscounts.map((d) => [d.lineId, d]));
  const names = new Map(r.appliedPromos.map((a) => [a.id, a.name]));
  return {
    subtotal: r.subtotal,
    discount: r.cartDiscount,
    shipping: r.shipping,
    shippingDiscount: r.shippingDiscount,
    total: r.total,
    lines: lines.map((l) => {
      const d = byLine.get(l.lineId);
      return {
        lineId: l.lineId,
        unitPrice: l.unitPrice,
        subtotal: d?.subtotal ?? Math.round(l.unitPrice * l.quantity * 100) / 100,
        discount: d?.discount ?? 0,
        total: d?.total ?? Math.round(l.unitPrice * l.quantity * 100) / 100,
        promotions: (d?.allocations ?? []).filter((a) => a.amount > 0).map((a) => names.get(a.promotionId) ?? ''),
      };
    }),
    code: r.code ? { code: r.code.code, ok: r.code.ok, reason: r.code.reason } : null,
    applied: r.appliedPromos.map((a) => ({
      name: a.name,
      code: a.code,
      discount: a.discount,
      shippingDiscount: a.shippingDiscount,
      text: [a.discount ? `−${formatMoney(a.discount)}` : '', a.shippingDiscount ? 'free shipping' : ''].filter(Boolean).join(', '),
    })),
    messages: r.messages.map((m) => ({ kind: m.kind, text: m.text })),
    nearMisses: r.nearMisses.map((n) => ({
      text: n.text,
      promotionName: n.promotionName,
      filter: n.filter,
      missingQuantity: n.missingQuantity,
      missingAmount: n.missingAmount,
    })),
    gifts: r.gifts.map((g) => ({
      productId: g.productId,
      variantId: g.variantId,
      quantity: g.quantity,
      promotionName: r.appliedPromos.find((a) => a.id === g.promotionId)?.name ?? '',
    })),
    orphanGiftLineIds: r.orphanGiftLineIds,
  };
}

/** Lebanese phone → national digits (same rule as public.normalize_phone in SQL). */
export function normalizePhone(p: string | null | undefined): string | null {
  const d = (p ?? '').replace(/\D/g, '').replace(/^(00)?961/, '').replace(/^0+/, '');
  return d || null;
}
