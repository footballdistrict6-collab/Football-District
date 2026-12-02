import { NextRequest, NextResponse, after } from 'next/server';
import { Resend } from 'resend';
import { capiContextFromRequest, sendCapiEvent } from '@/lib/metaCapi';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { parseCartLines, toPricingView, type PricingView, type ResolvedLine } from '@/lib/promotions/checkout';
import { cleanCode, isPromotionUuid, priceCart, resolveShopper } from '@/lib/promotions/server';

/**
 * The only way an order is placed from the storefront.
 *
 * Nothing the browser sends about money is trusted: prices, promotions, shipping,
 * total and loyalty points are recomputed on the server (lib/promotions/server.ts,
 * the same pricing /api/cart/price shows). If the result differs from what the
 * customer was shown, the order is NOT placed and the corrected numbers are returned
 * so the customer can review them.
 *
 * The order is written by the place_order database function in one transaction:
 * promotion usage limits are re-checked under a row lock, process_checkout creates
 * the order and moves stock, and the promotion redemptions are recorded.
 *
 * After the order exists: the staff notification email and the Meta CAPI Purchase
 * event are sent (after the response, so checkout stays fast).
 */

type Body = {
  customer?: { first_name?: unknown; last_name?: unknown; phone?: unknown; address?: unknown; notes?: unknown };
  promoCode?: unknown;
  lines?: unknown;
  expectedTotal?: unknown;
  sourceUrl?: unknown;
};

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status });

const priceChanged = (view: PricingView, error = 'Prices in your bag have been updated. Please review your total and place the order again.') =>
  bad(error, 409, {
    code: 'PRICE_CHANGED',
    prices: Object.fromEntries(view.lines.map((l) => [l.lineId, l.unitPrice])),
    discount: view.discount,
    total: view.total,
    pricing: view,
  });

export async function POST(req: NextRequest) {
  let body: Body;
  try {
    body = (await req.json()) ?? {};
  } catch {
    return bad('Invalid JSON');
  }

  // ---------------------------------------------------------------- validate input
  const c = body.customer ?? {};
  const customer = {
    first_name: str(c.first_name, 100),
    last_name: str(c.last_name, 100),
    phone: str(c.phone, 40),
    address: str(c.address, 500),
    notes: str(c.notes, 1000),
  };
  if (!customer.first_name || !customer.phone || !customer.address) return bad('Missing customer details');

  const parsed = parseCartLines(body.lines);
  if ('error' in parsed) return bad(parsed.error);

  // ---------------------------------------------------------------- authoritative pricing
  const shopper = await resolveShopper(req.headers.get('authorization'), customer.phone);
  const code = cleanCode(body.promoCode);

  const price = async () => {
    const outcome = await priceCart({ lines: parsed.lines, code, shopper });
    if (!outcome.ok) return { response: bad(outcome.error, outcome.status) } as const;
    const { result } = outcome.cart;
    if (code && !result.code?.ok) {
      return { response: bad(result.code?.reason ?? 'Invalid promo code', 409, { code: 'PROMO_INVALID' }) } as const;
    }
    return { cart: outcome.cart, view: toPricingView(outcome.cart.lines, result) } as const;
  };

  const first = await price();
  if ('response' in first) return first.response;
  const { cart, view } = first;

  // ---------------------------------------------------------------- confirm with customer
  if (Math.abs(view.total - (Number(body.expectedTotal) || 0)) > 0.01) return priceChanged(view);

  // ---------------------------------------------------------------- place order
  const { result, lines } = cart;
  const byLine = new Map(result.lineDiscounts.map((d) => [d.lineId, d]));
  const legacyApplied = result.appliedPromos.some((a) => a.id.startsWith('legacy:'));
  const pointsEarned = lines.reduce((s, l) => s + l.points, 0);

  const { data: orderId, error } = await supabaseAdmin().rpc('place_order', {
    p_customer: { ...customer, source: 'Website' },
    p_user_id: shopper.userId,
    p_customer_key: shopper.customerKey,
    p_phone_key: shopper.phoneKey,
    p_legacy_promo: legacyApplied ? cart.legacyCode : null,
    p_promo_code: result.code?.ok ? result.code.code : null,
    p_totals: {
      subtotal: view.subtotal,
      discount: view.discount,
      shipping: view.shipping,
      shipping_discount: view.shippingDiscount,
      total: view.total,
      points: pointsEarned,
    },
    p_items: lines.map((l) => {
      const d = byLine.get(l.lineId);
      return {
        variant_id: l.variantId,
        qty: l.quantity,
        price: l.unitPrice,
        product_id: l.productId,
        line_id: l.lineId,
        title: l.title || l.product.title,
        customizations: l.printText ? [{ kind: 'name_number', text: l.printText, price: l.printPrice }] : [],
        discount: d?.discount ?? 0,
        line_total: d?.total ?? l.unitPrice * l.quantity,
        allocations: d?.allocations ?? [],
      };
    }),
    p_redemptions: result.appliedPromos
      .filter((a) => isPromotionUuid(a.id))
      .map((a) => ({ promotion_id: a.id, amount: Math.round((a.discount + a.shippingDiscount) * 100) / 100 })),
    p_pricing: {
      applied: result.appliedPromos.map((a) => ({ id: a.id, name: a.name, code: a.code, discount: a.discount, shipping_discount: a.shippingDiscount })),
      code: result.code,
    },
  });

  if (error || !orderId) {
    const message = error?.message || 'Order could not be created';
    if (/PROMO_(LIMIT|CUSTOMER_LIMIT|UNAVAILABLE)/.test(message)) {
      // An offer ran out between pricing and placing: show the customer the new total.
      const again = await price();
      if ('response' in again) return again.response;
      return priceChanged(again.view, 'One of the offers in your bag is no longer available. Please review your total and place the order again.');
    }
    console.error('place_order failed:', message);
    return bad(message.includes('Out of stock') ? message : 'Order could not be created. Please try again.', 500);
  }

  // ---------------------------------------------------------------- side effects
  const ctx = capiContextFromRequest(req, body.sourceUrl);
  const productIds = [...new Set(lines.map((l) => l.productId))];

  after(async () => {
    await Promise.allSettled([
      sendOrderEmail({ orderId: String(orderId), customer, lines, view }),
      sendCapiEvent({
        eventName: 'Purchase',
        eventId: `purchase_${orderId}`, // matches the browser Pixel's eventID
        customData: {
          value: view.total,
          currency: 'USD',
          content_type: 'product',
          content_ids: productIds,
          contents: lines.map((l) => ({ id: l.productId, quantity: l.quantity, item_price: l.unitPrice })),
          num_items: lines.reduce((s, l) => s + l.quantity, 0),
          order_id: String(orderId),
        },
        user: { firstName: customer.first_name, lastName: customer.last_name, phone: customer.phone, country: 'lb' },
        ctx,
      }),
    ]);
  });

  return NextResponse.json({ orderId, total: view.total });
}

// -------------------------------------------------------------------- staff email

async function sendOrderEmail(o: {
  orderId: string;
  customer: { first_name: string; last_name: string; phone: string; address: string; notes: string };
  lines: ResolvedLine[];
  view: PricingView;
}) {
  if (!process.env.RESEND_API_KEY) {
    console.error('Order email skipped: RESEND_API_KEY is not set');
    return;
  }
  const resend = new Resend(process.env.RESEND_API_KEY);

  const byLine = new Map(o.view.lines.map((l) => [l.lineId, l]));
  const itemsHtml = o.lines
    .map((l) => {
      const detail = l.size ? ` (Size: ${esc(l.size)})` : l.title ? `<br/><small>${esc(l.title)}</small>` : '';
      const print = l.printText ? `<br/><small>Print: ${esc(l.printText)}</small>` : '';
      const d = byLine.get(l.lineId);
      const off = d && d.discount > 0 ? ` <span style="color:#4ade80">(−$${d.discount.toFixed(2)})</span>` : '';
      return `<li><strong>${l.quantity}x ${esc(l.product.title)}</strong>${detail} — $${l.unitPrice.toFixed(2)}${off}${print}</li>`;
    })
    .join('');
  const offersHtml = o.view.applied
    .map((a) => `<p style="color: #4ade80; margin: 4px 0;">${esc(a.name)}${a.code ? ` (${esc(a.code)})` : ''}: ${esc(a.text)}</p>`)
    .join('');

  try {
    await resend.emails.send({
      from: 'Football District Store <onboarding@resend.dev>',
      to: ['footballdistrict6@gmail.com'],
      subject: `🚨 NEW ORDER RECEIVED #${o.orderId.slice(0, 8).toUpperCase()} - $${o.view.total.toFixed(2)}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #0a0a0a; color: #ffffff; padding: 24px; border-radius: 12px; border: 1px solid #222;">
          <h1 style="color: #00AEEF; margin-bottom: 8px;">🚨 NEW ORDER RECEIVED!</h1>
          <p style="color: #cccccc; font-size: 14px;">You have received a new order on Football District.</p>
          <hr style="border: none; border-top: 1px solid #222; margin: 20px 0;" />
          <h3 style="color: #ffffff; margin-bottom: 12px;">👤 Customer Details:</h3>
          <p style="color: #cccccc; margin: 4px 0;"><strong>Name:</strong> ${esc(o.customer.first_name)} ${esc(o.customer.last_name)}</p>
          <p style="color: #cccccc; margin: 4px 0;"><strong>Phone:</strong> ${esc(o.customer.phone)}</p>
          <p style="color: #cccccc; margin: 4px 0;"><strong>Address:</strong> ${esc(o.customer.address)}</p>
          ${o.customer.notes ? `<p style="color: #facc15; margin: 4px 0;"><strong>Notes:</strong> ${esc(o.customer.notes)}</p>` : ''}
          <hr style="border: none; border-top: 1px solid #222; margin: 20px 0;" />
          <h3 style="color: #ffffff; margin-bottom: 12px;">🛍️ Order Items:</h3>
          <ul style="color: #cccccc; line-height: 1.6; padding-left: 20px;">${itemsHtml}</ul>
          <hr style="border: none; border-top: 1px solid #222; margin: 20px 0;" />
          <p style="color: #cccccc; margin: 4px 0;">Subtotal: $${o.view.subtotal.toFixed(2)}</p>
          ${offersHtml}
          ${o.view.discount > 0 ? `<p style="color: #4ade80; margin: 4px 0;">Discount: -$${o.view.discount.toFixed(2)}</p>` : ''}
          <p style="color: #cccccc; margin: 4px 0;">Delivery: $${(o.view.shipping - o.view.shippingDiscount).toFixed(2)}${o.view.shippingDiscount > 0 ? ' (free delivery offer)' : ''}</p>
          <h2 style="color: #00AEEF; margin: 8px 0 0;">Total Amount (COD): $${o.view.total.toFixed(2)}</h2>
          <p style="color: #888888; font-size: 12px; margin-top: 24px;">Football District Automated Notification System</p>
        </div>
      `,
    });
  } catch (err) {
    console.error('Order email failed:', err);
  }
}
