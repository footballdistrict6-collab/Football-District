'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { trackPageView } from '@/lib/analytics';

// Module-level so React Strict Mode's double effect (dev) can't fire the same PageView twice.
let lastTrackedUrl: string | null = null;

/**
 * Sends Meta PageView (Pixel + CAPI, deduplicated) on the initial load and on every
 * client-side navigation. The <head> snippet only runs fbq('init'), never 'track'.
 */
export function MetaPageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const url = `${pathname}?${searchParams.toString()}`;
    if (url === lastTrackedUrl) return;
    lastTrackedUrl = url;
    trackPageView();
  }, [pathname, searchParams]);

  return null;
}
