import { NextRequest, NextResponse } from 'next/server';
import { parseCartLines, toPricingView } from '@/lib/promotions/checkout';
import { cleanCode, priceCart, resolveShopper } from '@/lib/promotions/server';

/**
 * Prices the bag with every promotion that applies (plus the code, if any). The
 * cart and checkout pages show exactly this; /api/checkout recomputes it when the
 * order is placed.
 *
 * Body: { lines: [{ lineId, productId, variantId, quantity, title?, isGift? }], code?, phone? }
 * Auth: optional "Authorization: Bearer <supabase access token>" for member offers.
 */
export async function POST(req: NextRequest) {
  let body: { lines?: unknown; code?: unknown; phone?: unknown };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = parseCartLines(body.lines);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const shopper = await resolveShopper(req.headers.get('authorization'), typeof body.phone === 'string' ? body.phone.slice(0, 40) : null);
  const outcome = await priceCart({ lines: parsed.lines, code: cleanCode(body.code), shopper });
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });

  return NextResponse.json(toPricingView(outcome.cart.lines, outcome.cart.result), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
