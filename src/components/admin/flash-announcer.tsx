'use client';

import { useEffect, useRef } from 'react';

export interface FlashAnnouncerProps {
  /** The id of the message being shown. */
  id: string;
  message: string;
  /** Name and path of the cookie in which the browser notes what it has shown (src/lib/admin/flash.ts). */
  seenCookie: string;
  cookiePath: string;
}

/**
 * The script side of a confirmation that arrived with a redirect: it has the
 * message read out by screen readers, and notes that this message has been
 * shown, so the next page does not show it again.
 */
export function FlashAnnouncer({ id, message, seenCookie, cookiePath }: FlashAnnouncerProps) {
  const liveRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${seenCookie}=${encodeURIComponent(id)}; Path=${cookiePath}; Max-Age=120; SameSite=Lax${secure}`;
    // Text placed into a live region that already exists is announced; text that arrives with it often is not.
    const timer = window.setTimeout(() => {
      if (liveRef.current) liveRef.current.textContent = message;
    }, 100);
    return () => window.clearTimeout(timer);
  }, [id, message, seenCookie, cookiePath]);

  return <p ref={liveRef} className="sr-only" role="status" aria-live="polite" />;
}
