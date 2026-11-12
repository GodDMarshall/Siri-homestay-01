// The photograph manifest as the rest of the site reads it. Everything here comes
// from src/content/media.generated.ts (written by `npm run media:build`); the
// hand-written facts live in src/content/media.meta.ts.
import { media as generatedMedia, mediaTags, ogImages } from './media.generated';
import type { MediaItem, MediaVariant } from './media.types';

export type {
  MediaItem,
  MediaManifest,
  MediaMeta,
  MediaSource,
  MediaVariant,
  Region,
} from './media.types';

export const media = generatedMedia;

/** Every photograph id, e.g. 'ext-wide-dusk'. */
export type MediaId = keyof typeof media;

/** The fixed tag vocabulary, in the order the gallery lists it. */
export const MEDIA_TAGS = mediaTags;
export type MediaTag = (typeof mediaTags)[number];

export interface OgImage {
  src: string;
  width: number;
  height: number;
}

export type OgImageId = keyof typeof ogImages;

/** The social-share image used when a page does not name its own. */
export const DEFAULT_OG_IMAGE_ID: OgImageId = 'ext-wide-dusk';

const manifest: Record<string, MediaItem> = media;

/** All photographs in the order of docs/source/PHOTO_CATALOG.md. */
export const allMedia: readonly MediaItem[] = Object.values(manifest);

export function isMediaId(id: string): id is MediaId {
  return Object.hasOwn(media, id);
}

export function getMedia(id: MediaId): MediaItem {
  return media[id];
}

/** For ids that arrive as plain strings (URLs, stored data). */
export function findMedia(id: string): MediaItem | undefined {
  return isMediaId(id) ? media[id] : undefined;
}

/** Photographs carrying `tag`, in catalogue order. */
export function mediaByTag(tag: MediaTag): MediaItem[] {
  return allMedia.filter((item) => item.tags.includes(tag));
}

/**
 * The 1200 x 630 social-share image for a photograph. Only a few photographs
 * have one; any other id, or none, gives the site default.
 */
export function ogImage(id?: string): OgImage {
  return ogImages[id !== undefined && isOgImageId(id) ? id : DEFAULT_OG_IMAGE_ID];
}

function isOgImageId(id: string): id is OgImageId {
  return Object.hasOwn(ogImages, id);
}

/** A `srcset` value for one format, e.g. "/media/dining/480.1a2b3c4d.avif 480w, ...". */
export function toSrcSet(variants: readonly MediaVariant[]): string {
  return variants.map((variant) => `${variant.src} ${variant.width}w`).join(', ');
}

/**
 * The best variant for a surface `targetWidth` device pixels wide: the smallest
 * one that is at least that wide, otherwise the largest there is. `maxWidth`
 * caps the choice (a phone's texture budget, or the GPU's MAX_TEXTURE_SIZE);
 * if every variant is wider than the cap, the smallest is returned.
 *
 *   pickVariant(item.webp, canvas.width)
 *   pickVariant(item.depth, canvas.width / 2, 1024)
 */
export function pickVariant(
  variants: readonly MediaVariant[],
  targetWidth: number,
  maxWidth: number = Number.POSITIVE_INFINITY,
): MediaVariant {
  let smallest: MediaVariant | undefined;
  let largestAllowed: MediaVariant | undefined;
  let best: MediaVariant | undefined;
  for (const variant of variants) {
    if (!smallest || variant.width < smallest.width) smallest = variant;
    if (variant.width > maxWidth) continue;
    if (!largestAllowed || variant.width > largestAllowed.width) largestAllowed = variant;
    if (variant.width >= targetWidth && (!best || variant.width < best.width)) best = variant;
  }
  const chosen = best ?? largestAllowed ?? smallest;
  if (!chosen) {
    throw new Error('pickVariant needs at least one variant to choose from.');
  }
  return chosen;
}
