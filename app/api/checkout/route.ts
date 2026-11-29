import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { capiContextFromRequest, sendCapiEvent } from '@/lib/metaCapi';
import { calculatePromoDiscount, type PromoCode } from '@/lib/promo';

/**
 * The only way an order is placed from the storefront.
 *
 * Nothing the browser sends about money is trusted: unit prices, promo discount,
 * shipping, total and loyalty points are all recomputed from the database. If the
 * result differs from what the customer was shown, the order is NOT placed and the
 * corrected numbers are returned so the customer can review them.
 *
 * After the order exists: the staff notification email and the Meta CAPI Purchase
 * event are sent (after the response, so checkout stays fast).
 */

const SHIPPING = 4.0;
const PRINT_SURCHARGE = 5.0;
const DEFAULT_POINTS = 20;

type Line = { lineId?: unknown; productId?: unknown; variantId?: unknown; quantity?: unknown; title?: unknown };
type Body = {
  customer?: { first_name?: unknown; last_name?: unknown; phone?: unknown; address?: unknown; notes?: unknown };
  promoCode?: unknown;
  lines?: Line[];
  expectedTotal?: unknown;
  sourceUrl?: unknown;
};

type PricedLine = {
  lineId: string;
  productId: string;
  variantId: string;
  quantity: number;
  title: string;
  productTitle: string;
  category: string | null;
  size: string | null;
  printText: string;
  unitPrice: number;
  points: number;
};

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const round2 = (n: number) => Math.round(n * 100) / 100;
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status });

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

  const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, 50) : [];
  if (rawLines.length === 0) return bad('Order has no items');

  const lines = rawLines.map((l) => ({
    lineId: str(l.lineId, 300),
    productId: str(String(l.productId ?? ''), 50),
    variantId: l.variantId == null ? '' : String(l.variantId),
    quantity: Math.min(99, Math.max(1, Math.floor(Number(l.quantity)) || 1)),
    title: str(l.title, 300),
  }));
  if (lines.some((l) => !l.productId || !l.variantId)) {
    return bad('Some items in your bag need updating. Please clear your cart and re-add them.');
  }

  // Run DB calls as the shopper (forwarding their Supabase session when logged in) so
  // RLS and auth.uid()-based logic such as loyalty points behave exactly as before.
  const authHeader = req.headers.get('authorization');
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: authHeader?.startsWith('Bearer ') ? { headers: { Authorization: authHeader } } : undefined,
  });

  // ---------------------------------------------------------------- authoritative prices
  const productIds = [...new Set(lines.map((l) => l.productId))];
  const realVariantIds = [...new Set(lines.map((l) => l.variantId).filter((id) => !id.startsWith('fallback-')))];

  const [{ data: products, error: pErr }, { data: variants, error: vErr }] = await Promise.all([
    supabase.from('products').select('id, title, price, category, loyalty_points_earned, in_stock').in('id', productIds),
    realVariantIds.length
      ? supabase.from('product_variants').select('id, product_id, size').in('id', realVariantIds)
      : Promise.resolve({ data: [] as { id: unknown; product_id: unknown; size: unknown }[], error: null }),
  ]);
  if (pErr || vErr) return bad('Could not verify your bag right now. Please try again.', 503);

  const productById = new Map((products ?? []).map((p) => [String(p.id), p]));
  const variantById = new Map((variants ?? []).map((v) => [String(v.id), v]));

  const priced: PricedLine[] = [];
  for (const l of lines) {
    const product = productById.get(l.productId);
    if (!product) return bad('An item in your bag is no longer available. Please review your cart.', 409);
    if (product.in_stock === false) return bad(`Out of stock: ${product.title}`, 409);

    let size: string | null = null;
    if (!l.variantId.startsWith('fallback-')) {
      const variant = variantById.get(l.variantId);
      if (!variant || String(variant.product_id) !== l.productId) {
        return bad('An item in your bag is no longer available. Please review your cart.', 409);
      }
      size = variant.size == null ? null : String(variant.size);
    }

    const isPrinted = l.lineId.includes('-PRINT-');
    const unitPrice = round2((Number(product.price) || 0) + (isPrinted ? PRINT_SURCHARGE : 0));
    const points = Number(product.loyalty_points_earned) > 0 ? Number(product.loyalty_points_earned) : DEFAULT_POINTS;
    priced.push({
      ...l,
      productTitle: String(product.title ?? ''),
      category: product.category == null ? null : String(product.category),
      size,
      printText: isPrinted ? l.lineId.split('-PRINT-')[1] ?? '' : '',
      unitPrice,
      points: points * l.quantity,
    });
  }

  const subtotal = round2(priced.reduce((s, l) => s + l.unitPrice * l.quantity, 0));

  // ---------------------------------------------------------------- authoritative promo
  const promoCode = str(body.promoCode, 50).toUpperCase();
  let discount = 0;
  if (promoCode) {
    const { data: promo } = await supabase
      .from('promo_codes')
      .select('*')
      .eq('code', promoCode)
      .eq('is_active', true)
      .maybeSingle();
    const result = promo
      ? calculatePromoDiscount(promo as PromoCode, priced.map((l) => ({ price: l.unitPrice, quantity: l.quantity, category: l.category })))
      : ({ ok: false, error: '❌ Invalid or expired promo code.' } as const);
    if (!result.ok) return bad(result.error, 409, { code: 'PROMO_INVALID' });
    discount = result.discount;
  }

  const total = round2(Math.max(0, subtotal + SHIPPING - discount));
  const pointsEarned = priced.reduce((s, l) => s + l.points, 0);

  // ---------------------------------------------------------------- confirm with customer
  if (Math.abs(total - (Number(body.expectedTotal) || 0)) > 0.01) {
    return bad('Prices in your bag have been updated. Please review your total and place the order again.', 409, {
      code: 'PRICE_CHANGED',
      prices: Object.fromEntries(priced.map((l) => [l.lineId, l.unitPrice])),
      discount,
      total,
    });
  }

  // ---------------------------------------------------------------- place order
  const { data: orderId, error } = await supabase.rpc('process_checkout', {
    p_first_name: customer.first_name,
    p_last_name: customer.last_name,
    p_phone: customer.phone,
    p_address: customer.address,
    p_notes: customer.notes || null,
    p_source: 'Website',
    p_promo: promoCode || null,
    p_total: total,
    p_points_earned: pointsEarned,
    p_items: priced.map((l) => ({ variant_id: l.variantId, qty: l.quantity, price: l.unitPrice })),
  });

  if (error || !orderId) return bad(error?.message || 'Order could not be created');

  // ---------------------------------------------------------------- side effects
  const ctx = capiContextFromRequest(req, body.sourceUrl);

  after(async () => {
    await Promise.allSettled([
      sendOrderEmail({ orderId: String(orderId), customer, priced, subtotal, discount, total, promoCode }),
      sendCapiEvent({
        eventName: 'Purchase',
        eventId: `purchase_${orderId}`, // matches the browser Pixel's eventID
        customData: {
          value: total,
          currency: 'USD',
          content_type: 'product',
          content_ids: productIds,
          contents: priced.map((l) => ({ id: l.productId, quantity: l.quantity, item_price: l.unitPrice })),
          num_items: priced.reduce((s, l) => s + l.quantity, 0),
          order_id: String(orderId),
        },
        user: { firstName: customer.first_name, lastName: customer.last_name, phone: customer.phone, country: 'lb' },
        ctx,
      }),
    ]);
  });

  return NextResponse.json({ orderId, total });
}

// -------------------------------------------------------------------- staff email

async function sendOrderEmail(o: {
  orderId: string;
  customer: { first_name: string; last_name: string; phone: string; address: string; notes: string };
  priced: PricedLine[];
  subtotal: number;
  discount: number;
  total: number;
  promoCode: string;
}) {
  if (!process.env.RESEND_API_KEY) {
    console.error('Order email skipped: RESEND_API_KEY is not set');
    return;
  }
  const resend = new Resend(process.env.RESEND_API_KEY);

  const itemsHtml = o.priced
    .map((l) => {
      const detail = l.size ? ` (Size: ${esc(l.size)})` : l.title ? `<br/><small>${esc(l.title)}</small>` : '';
      const print = l.printText ? `<br/><small>Print: ${esc(l.printText)}</small>` : '';
      return `<li><strong>${l.quantity}x ${esc(l.productTitle)}</strong>${detail} — $${l.unitPrice.toFixed(2)}${print}</li>`;
    })
    .join('');

  try {
    await resend.emails.send({
      from: 'Football District Store <onboarding@resend.dev>',
      to: ['footballdistrict6@gmail.com'],
      subject: `🚨 NEW ORDER RECEIVED #${o.orderId.slice(0, 8).toUpperCase()} - $${o.total.toFixed(2)}`,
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
          <p style="color: #cccccc; margin: 4px 0;">Subtotal: $${o.subtotal.toFixed(2)}</p>
          ${o.discount > 0 ? `<p style="color: #4ade80; margin: 4px 0;">Discount (${esc(o.promoCode)}): -$${o.discount.toFixed(2)}</p>` : ''}
          <p style="color: #cccccc; margin: 4px 0;">Delivery: $${SHIPPING.toFixed(2)}</p>
          <h2 style="color: #00AEEF; margin: 8px 0 0;">Total Amount (COD): $${o.total.toFixed(2)}</h2>
          <p style="color: #888888; font-size: 12px; margin-top: 24px;">Football District Automated Notification System</p>
        </div>
      `,
    });
  } catch (err) {
    console.error('Order email failed:', err);
  }
}
