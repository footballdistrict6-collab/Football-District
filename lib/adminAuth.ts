import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

/** Returns the admin's user id when the bearer token belongs to an admin, else null. */
export async function requireAdmin(authHeader: string | null): Promise<string | null> {
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  const db = supabaseAdmin();
  const { data } = await db.auth.getUser(token);
  if (!data.user) return null;
  const { data: profile } = await db.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
  return profile?.role === 'admin' ? data.user.id : null;
}
