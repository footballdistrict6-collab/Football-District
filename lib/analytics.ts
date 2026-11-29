/**
 * Unified e-commerce tracking: Meta Pixel (browser) + Meta Conversions API (server)
 * + Google Analytics 4.
 *
 * Deduplication: every Meta event gets ONE event_id that is sent to both the Pixel
 * (`eventID`) and CAPI (`event_id`). Meta merges the pair into a single event.
 *
 * Catalog / audience consistency: `content_ids` is ALWAYS the base product id
 * (products.id), never a cart line id or variant id, on every event.
 */

export const FB_PIXEL_ID = process.env.NEXT_PUBLIC_FB_PIXEL_ID || '1722417688864625';
export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || '';
export const CURRENCY = 'USD';

type MetaEventName = 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'Contact';

export interface MetaUserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  country?: string;
}

export interface TrackedItem {
  productId: string | number;
  name: string;
  price: number;
  quantity: number;
  category?: string;
  variant?: string;
}

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const newEventId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Cart line ids are "<productId>-<size>[-PRINT-...]" and products.id is a UUID.
 * Newer cart items store product_id; older saved carts are parsed from the line id.
 */
export const productIdFromCartItem = (item: { id: string; product_id?: string | number }) => {
  if (item.product_id != null && item.product_id !== '') return String(item.product_id);
  const id = String(item.id);
  return id.match(UUID_PREFIX)?.[0] ?? id.split('-')[0];
};

// ---------------------------------------------------------------- Meta

function trackMeta(
  eventName: MetaEventName,
  customData: Record<string, unknown> = {},
  userData: MetaUserData = {},
  eventId: string = newEventId(),
  { sendToCapi = true }: { sendToCapi?: boolean } = {}
) {
  if (typeof window === 'undefined') return;

  // 1. Browser Pixel (the inline stub in <head> queues calls until fbevents.js loads)
  window.fbq?.('track', eventName, customData, { eventID: eventId });

  if (!sendToCapi) return;

  // 2. Server CAPI, same event_id. keepalive lets it survive a navigation/unload.
  fetch('/api/fb-conversion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      eventName,
      eventId,
      customData,
      userData,
      sourceUrl: window.location.href,
    }),
  }).catch((err) => console.error('CAPI request failed', err));
}

// ---------------------------------------------------------------- GA4

function trackGa(eventName: string, params: Record<string, unknown>) {
  if (typeof window === 'undefined' || !GA_MEASUREMENT_ID) return;
  window.gtag?.('event', eventName, params);
}

const toGaItems = (items: TrackedItem[]) =>
  items.map((i) => ({
    item_id: String(i.productId),
    item_name: i.name,
    item_category: i.category,
    item_variant: i.variant,
    price: round2(i.price),
    quantity: i.quantity,
  }));

const toMetaContents = (items: TrackedItem[]) =>
  items.map((i) => ({ id: String(i.productId), quantity: i.quantity, item_price: round2(i.price) }));

const uniqueIds = (items: TrackedItem[]) => [...new Set(items.map((i) => String(i.productId)))];
const sumQty = (items: TrackedItem[]) => items.reduce((s, i) => s + (Number(i.quantity) || 1), 0);

// ---------------------------------------------------------------- Public API

/**
 * Meta PageView. GA4 page views are NOT sent here: gtag's `config` sends the first
 * one and GA4 Enhanced Measurement ("page changes based on browser history events",
 * on by default) sends SPA navigations. Sending them manually would double count.
 */
export function trackPageView() {
  trackMeta('PageView');
}

export function trackViewContent(item: TrackedItem) {
  const value = round2(item.price);
  trackMeta('ViewContent', {
    content_ids: [String(item.productId)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    contents: toMetaContents([{ ...item, quantity: 1 }]),
    value,
    currency: CURRENCY,
  });
  trackGa('view_item', { currency: CURRENCY, value, items: toGaItems([{ ...item, quantity: 1 }]) });
}

export function trackAddToCart(item: TrackedItem) {
  const value = round2(item.price * item.quantity);
  trackMeta('AddToCart', {
    content_ids: [String(item.productId)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    contents: toMetaContents([item]),
    value,
    currency: CURRENCY,
  });
  trackGa('add_to_cart', { currency: CURRENCY, value, items: toGaItems([item]) });
}

export function trackInitiateCheckout(items: TrackedItem[], value: number) {
  trackMeta('InitiateCheckout', {
    content_ids: uniqueIds(items),
    content_type: 'product',
    contents: toMetaContents(items),
    num_items: sumQty(items),
    value: round2(value),
    currency: CURRENCY,
  });
  trackGa('begin_checkout', { currency: CURRENCY, value: round2(value), items: toGaItems(items) });
}

export function trackPurchase(order: {
  orderId: string | number;
  items: TrackedItem[];
  /** Amount the customer pays: subtotal - discount + shipping (same as orders.total). */
  value: number;
  shipping: number;
  coupon?: string | null;
}) {
  const orderId = String(order.orderId);
  trackMeta(
    'Purchase',
    {
      content_ids: uniqueIds(order.items),
      content_type: 'product',
      contents: toMetaContents(order.items),
      num_items: sumQty(order.items),
      value: round2(order.value),
      currency: CURRENCY,
      order_id: orderId,
    },
    {},
    // Must match the event_id /api/checkout sends to CAPI (server-side) for this order.
    `purchase_${orderId}`,
    // The server copy is sent by /api/checkout only after the order really exists.
    { sendToCapi: false }
  );
  // GA4 dedupes purchases by transaction_id.
  trackGa('purchase', {
    transaction_id: orderId,
    currency: CURRENCY,
    value: round2(order.value),
    shipping: round2(order.shipping),
    coupon: order.coupon || undefined,
    items: toGaItems(order.items),
  });
}

export function trackContact(item: TrackedItem, method: string) {
  const value = round2(item.price);
  trackMeta('Contact', {
    content_ids: [String(item.productId)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    value,
    currency: CURRENCY,
  });
  trackGa('generate_lead', { currency: CURRENCY, value, method });
}
