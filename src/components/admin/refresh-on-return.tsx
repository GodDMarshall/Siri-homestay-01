'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** A tab left alone for this long shows old numbers: fetch them again when the person comes back. */
const STALE_AFTER_MS = 90_000;

/**
 * Keeps a dashboard that is left open honest. When the person returns to the
 * tab after a while, the page that is open is fetched again, with the frame's
 * counts: a new enquiry shows up without anyone pressing reload. Nothing is
 * fetched while a form field has the focus, so typing is never disturbed.
 */
export function RefreshOnReturn() {
  const router = useRouter();

  useEffect(() => {
    let hiddenAt: number | null = null;

    function isTyping(): boolean {
      const active = document.activeElement;
      return (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      );
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (away >= STALE_AFTER_MS && !isTyping() && !document.querySelector('dialog[open]')) {
        router.refresh();
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [router]);

  return null;
}
