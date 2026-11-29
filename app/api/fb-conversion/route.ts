import { NextRequest, NextResponse } from 'next/server';
import { capiContextFromRequest, isCapiConfigured, sendCapiEvent } from '@/lib/metaCapi';

/**
 * Browser-triggered CAPI events. Purchase is deliberately NOT accepted here: it is sent
 * only by /api/checkout after a real order is created, so it can't be spoofed.
 */
const ALLOWED_EVENTS = new Set(['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Contact']);
const ALLOWED_CUSTOM_KEYS = [
  'value', 'currency', 'content_ids', 'content_name', 'content_category',
  'content_type', 'contents', 'num_items',
] as const;

type Body = {
  eventName?: string;
  eventId?: unknown;
  customData?: Record<string, unknown>;
  userData?: Record<string, unknown>;
  sourceUrl?: unknown;
};

export async function POST(req: NextRequest) {
  if (!isCapiConfigured()) {
    return NextResponse.json({ error: 'CAPI not configured' }, { status: 500 });
  }

  let body: Body;
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { eventName = '', eventId, customData = {}, userData = {}, sourceUrl = '' } = body;

  if (!ALLOWED_EVENTS.has(eventName)) {
    return NextResponse.json({ error: 'Event not allowed' }, { status: 400 });
  }
  if (typeof eventId !== 'string' || !eventId || eventId.length > 100) {
    return NextResponse.json({ error: 'eventId required for deduplication' }, { status: 400 });
  }

  const custom_data: Record<string, unknown> = {};
  for (const key of ALLOWED_CUSTOM_KEYS) {
    if (customData[key] !== undefined) custom_data[key] = customData[key];
  }
  if (custom_data.value !== undefined) {
    custom_data.value = Number(custom_data.value) || 0;
    custom_data.currency = 'USD';
  }

  const result = await sendCapiEvent({
    eventName,
    eventId,
    customData: custom_data,
    user: userData,
    ctx: capiContextFromRequest(req, sourceUrl),
  });

  return result.ok
    ? NextResponse.json({ success: true, events_received: result.eventsReceived })
    : NextResponse.json({ success: false, error: result.error }, { status: 502 });
}
