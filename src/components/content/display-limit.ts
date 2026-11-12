import type { MediaItem } from '@/content/media';

/**
 * How far a photograph from the 2016 shoot may be enlarged beyond its own pixels
 * before it turns soft (docs/source/PHOTO_CATALOG.md, "Notes for motion work").
 */
export const UPSCALE_LIMIT = 1.5;

type Measured = Pick<MediaItem, 'source' | 'width'>;

/**
 * The widest a photograph may be shown, in CSS pixels. The 2016 photographs go up
 * to one and a half times their pixel width; the 2026 phone photographs are noisy
 * and never go above their own size.
 */
export function displayLimitPx(item: Measured): number {
  return item.source === 'client-2026' ? item.width : Math.floor(item.width * UPSCALE_LIMIT);
}

/**
 * The `sizes` value of a photograph that spans the window until it reaches its
 * limit: the browser then never fetches a file larger than will be shown.
 */
export function fullWidthSizes(item: Measured): string {
  const limit = displayLimitPx(item);
  return `(min-width: ${limit}px) ${limit}px, 100vw`;
}
