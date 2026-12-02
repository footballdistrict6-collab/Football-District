import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

/**
 * Manual (WhatsApp) order from the admin dashboard. Admin only. The price comes
 * from the catalog; process_checkout creates the order and deducts stock.
 *
 * Body: { first_name, last_name, phone, address, variant_id, qty }
 */
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  }
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const variantId = Number(b.variant_id);
  const qty = Math.min(999, Math.max(1, Math.floor(Number(b.qty)) || 1));
  if (!str(b.first_name) || !str(b.phone) || !Number.isInteger(variantId)) {
    return NextResponse.json({ error: 'Missing order details' }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data: variant } = await db
    .from('product_variants')
    .select('id, price_override, products (price)')
    .eq('id', variantId)
    .maybeSingle();
  if (!variant) return NextResponse.json({ error: 'Unknown variant' }, { status: 400 });
  const product = (Array.isArray(variant.products) ? variant.products[0] : variant.products) as { price?: number | string } | null;
  const unitPrice = Number(variant.price_override ?? product?.price ?? 0) || 0;

  const { data: orderId, error } = await db.rpc('process_checkout', {
    p_first_name: str(b.first_name, 100),
    p_last_name: str(b.last_name, 100),
    p_phone: str(b.phone, 40),
    p_address: str(b.address),
    p_notes: 'Manual WhatsApp Order',
    p_source: 'WhatsApp',
    p_promo: null,
    p_total: Math.round(unitPrice * qty * 100) / 100,
    p_points_earned: 0,
    p_items: [{ variant_id: variantId, qty, price: unitPrice }],
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ orderId });
}
