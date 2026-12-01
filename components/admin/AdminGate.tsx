"use client";

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ShieldAlert, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

/**
 * Renders children only for signed-in users whose profiles.role is 'admin'.
 *
 * This is a UX gate, not the security boundary: the database enforces admin-only
 * writes with RLS (`public.is_admin()`, migration 0001). It keeps non-admins from
 * seeing a dashboard whose every action would be refused anyway.
 */
export default function AdminGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'allowed' | 'signed_out' | 'forbidden'>('checking');

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        if (!cancelled) setState('signed_out');
        return;
      }
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
      if (!cancelled) setState(profile?.role === 'admin' ? 'allowed' : 'forbidden');
    };

    check();
    const { data: sub } = supabase.auth.onAuthStateChange(() => { check(); });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (state === 'allowed') return <>{children}</>;

  return (
    <div className="bg-[#0a0a0a] min-h-screen text-white flex items-center justify-center px-6">
      {state === 'checking' ? (
        <div className="flex items-center gap-3 text-gray-400">
          <Loader2 className="w-5 h-5 animate-spin" /> Checking access…
        </div>
      ) : (
        <div className="bg-[#121212] border border-[#1f1f1f] rounded-2xl p-10 max-w-md text-center space-y-4">
          <ShieldAlert className="w-12 h-12 text-[#00AEEF] mx-auto" />
          <h1 className="text-2xl font-extrabold">Admins only</h1>
          <p className="text-gray-400 text-sm">
            {state === 'signed_out'
              ? 'Sign in with an admin account to open the dashboard.'
              : 'This account does not have admin access.'}
          </p>
          <Link
            href="/login"
            className="inline-block bg-[#00AEEF] hover:bg-blue-500 text-white font-bold px-6 py-3 rounded-xl transition"
          >
            {state === 'signed_out' ? 'Sign in' : 'Switch account'}
          </Link>
        </div>
      )}
    </div>
  );
}
