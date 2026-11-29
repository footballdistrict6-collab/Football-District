import crypto from 'crypto';
import type { NextRequest } from 'next/server';

/** Server-side Meta Conversions API helper, shared by /api/fb-conversion and /api/checkout. */

export interface CapiUserInput {
  email?: unknown;
  phone?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  country?: unknown;
}

/** Request-derived matching signals. Read these BEFORE any `after()` callback. */
export interface CapiRequestContext {
  ip?: string;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  sourceUrl?: string;
}

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const normText = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** Meta wants digits only, with country code. Local Lebanese numbers get 961 prefixed. */
export function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  const isInternational = trimmed.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (isInternational || digits.startsWith('961')) return digits;
  return `961${digits.replace(/^0+/, '')}`;
}

/** Build fbc from an fbclid in the page URL when the _fbc cookie isn't set yet. */
function fbcFromUrl(sourceUrl: string): string | undefined {
  try {
    const fbclid = new URL(sourceUrl).searchParams.get('fbclid');
    return fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined;
  } catch {
    return undefined;
  }
}

export function capiContextFromRequest(req: NextRequest, sourceUrl: unknown): CapiRequestContext {
  const url = typeof sourceUrl === 'string' ? sourceUrl : '';
  const ip = (req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '').split(',')[0].trim();
  return {
    ip: ip || undefined,
    userAgent: req.headers.get('user-agent') || undefined,
    fbp: req.cookies.get('_fbp')?.value,
    fbc: req.cookies.get('_fbc')?.value || fbcFromUrl(url),
    sourceUrl: url || undefined,
  };
}

export function isCapiConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_FB_PIXEL_ID && process.env.FB_CONVERSIONS_API_TOKEN);
}

export async function sendCapiEvent(args: {
  eventName: string;
  eventId: string;
  customData: Record<string, unknown>;
  user?: CapiUserInput;
  ctx: CapiRequestContext;
}): Promise<{ ok: true; eventsReceived?: number } | { ok: false; error: string }> {
  const PIXEL_ID = process.env.NEXT_PUBLIC_FB_PIXEL_ID;
  const TOKEN = process.env.FB_CONVERSIONS_API_TOKEN;
  const API_VERSION = process.env.FB_GRAPH_API_VERSION || 'v24.0';
  const TEST_EVENT_CODE = process.env.FB_TEST_EVENT_CODE; // set only while testing in Events Manager

  if (!PIXEL_ID || !TOKEN) {
    console.error('CAPI: NEXT_PUBLIC_FB_PIXEL_ID or FB_CONVERSIONS_API_TOKEN is not set');
    return { ok: false, error: 'CAPI not configured' };
  }

  const { ctx, user = {} } = args;
  const user_data: Record<string, unknown> = {
    client_user_agent: ctx.userAgent,
    client_ip_address: ctx.ip,
    fbp: ctx.fbp,
    fbc: ctx.fbc,
  };
  const email = normText(user.email);
  const phone = normalizePhone(user.phone);
  const fn = normText(user.firstName);
  const ln = normText(user.lastName);
  const country = normText(user.country);
  if (email) user_data.em = [sha256(email)];
  if (phone) user_data.ph = [sha256(phone)];
  if (fn) user_data.fn = [sha256(fn)];
  if (ln) user_data.ln = [sha256(ln)];
  if (country) user_data.country = [sha256(country)];

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: args.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: args.eventId, // must equal the Pixel's eventID for deduplication
        action_source: 'website',
        event_source_url: ctx.sourceUrl,
        user_data,
        custom_data: args.customData,
      },
    ],
    access_token: TOKEN,
  };
  if (TEST_EVENT_CODE) payload.test_event_code = TEST_EVENT_CODE;

  try {
    const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${PIXEL_ID}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const meta = await res.json();
    if (!res.ok) {
      console.error('CAPI error from Meta:', args.eventName, meta?.error?.message);
      return { ok: false, error: meta?.error?.message || 'Meta rejected the event' };
    }
    return { ok: true, eventsReceived: meta?.events_received };
  } catch (error) {
    console.error('CAPI network error:', error);
    return { ok: false, error: 'Failed to reach Meta' };
  }
}
