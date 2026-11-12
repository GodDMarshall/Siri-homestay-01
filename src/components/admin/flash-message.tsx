import { Notice } from '@/components/ui/notice';
import { FLASH_COOKIE_PATH, FLASH_SEEN_COOKIE, readFlash } from '@/lib/admin/flash';
import { FlashAnnouncer } from './flash-announcer';

/**
 * Shows the confirmation left by the action that redirected here ("Booking
 * SR-4M8T2X was created."), once. `PageHeader` renders it by itself; use it
 * directly only on a page without a PageHeader.
 */
export async function FlashMessage({ className }: { className?: string }) {
  const flash = await readFlash();
  if (!flash) return null;
  return (
    <div className={className} data-flash={flash.tone}>
      <Notice tone={flash.tone}>
        <p>{flash.message}</p>
      </Notice>
      <FlashAnnouncer
        id={flash.id}
        message={flash.message}
        seenCookie={FLASH_SEEN_COOKIE}
        cookiePath={FLASH_COOKIE_PATH}
      />
    </div>
  );
}
