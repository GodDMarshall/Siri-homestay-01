// What the gallery shows for a given filter. Pure functions over the photograph
// manifest, so the page, the lightbox and the tests agree on one order.
import {
  MEDIA_TAGS,
  allMedia,
  mediaByTag,
  toSrcSet,
  type MediaItem,
  type MediaTag,
} from '@/content/media';
import { displayLimitPx } from './display-limit';
import type { LightboxSlide } from './lightbox-model';

export const GALLERY_PATH = '/gallery';

/** The name of the query parameter that carries the filter: /gallery?tag=lawn. */
export const TAG_PARAM = 'tag';

/** Every photograph carries exactly one of these (src/content/media.meta.ts). */
const LIGHT_TAGS: readonly MediaTag[] = ['day', 'dusk', 'night'];

export function isMediaTag(value: string): value is MediaTag {
  return (MEDIA_TAGS as readonly string[]).includes(value);
}

/**
 * The filter named by the `tag` query parameter, or null for "all photographs".
 * Anything that is not a tag of the manifest counts as no filter.
 */
export function parseTagParam(value: string | string[] | undefined): MediaTag | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (first === undefined) return null;
  const tag = first.trim().toLowerCase();
  return isMediaTag(tag) ? tag : null;
}

/** A tag as a filter label: "exterior" becomes "Exterior". */
export function tagLabel(tag: MediaTag): string {
  return tag.charAt(0).toUpperCase() + tag.slice(1);
}

export function galleryHref(tag: MediaTag | null): string {
  return tag ? `${GALLERY_PATH}?${TAG_PARAM}=${tag}` : GALLERY_PATH;
}

/** "1 photograph", "17 photographs". */
export function photographCount(count: number): string {
  return `${count} ${count === 1 ? 'photograph' : 'photographs'}`;
}

export interface TagFilter {
  /** Null is the "all photographs" filter. */
  tag: MediaTag | null;
  label: string;
  /** How many photographs the filter shows. */
  count: number;
  href: string;
  current: boolean;
}

export interface TagFilterSet {
  all: TagFilter;
  /** What a photograph shows: exterior, bedroom, lawn and so on. */
  subjects: TagFilter[];
  /** The light it was taken in: day, dusk or night. */
  light: TagFilter[];
}

/** The filter links in the manifest's own tag order, each with its count. */
export function tagFilters(active: MediaTag | null): TagFilterSet {
  const toFilter = (tag: MediaTag): TagFilter => ({
    tag,
    label: tagLabel(tag),
    count: mediaByTag(tag).length,
    href: galleryHref(tag),
    current: tag === active,
  });
  return {
    all: {
      tag: null,
      label: 'All',
      count: allMedia.length,
      href: galleryHref(null),
      current: active === null,
    },
    subjects: MEDIA_TAGS.filter((tag) => !LIGHT_TAGS.includes(tag)).map(toFilter),
    light: MEDIA_TAGS.filter((tag) => LIGHT_TAGS.includes(tag)).map(toFilter),
  };
}

export interface GalleryGroup {
  id: string;
  heading: string;
  items: MediaItem[];
}

/**
 * The photographs to show, in catalogue order. Unfiltered, they fall into the
 * manifest's two halves, outside and inside; a filter gives a single group.
 */
export function galleryGroups(active: MediaTag | null): GalleryGroup[] {
  if (active) {
    return [{ id: active, heading: tagLabel(active), items: mediaByTag(active) }];
  }
  return [
    { id: 'outside', heading: 'Outside', items: mediaByTag('exterior') },
    { id: 'inside', heading: 'Inside', items: mediaByTag('interior') },
  ];
}

/** One line for the status text under the filters. */
export function gallerySummary(active: MediaTag | null): string {
  if (!active) return `Showing all ${photographCount(allMedia.length)}.`;
  const shown = mediaByTag(active).length;
  return `Showing ${shown} of ${photographCount(allMedia.length)}: ${tagLabel(active)}.`;
}

export function toSlide(item: MediaItem): LightboxSlide {
  return {
    id: item.id,
    alt: item.alt,
    caption: item.caption,
    src: item.jpeg.src,
    width: item.jpeg.width,
    height: item.jpeg.height,
    avifSrcSet: toSrcSet(item.avif),
    webpSrcSet: toSrcSet(item.webp),
    maxWidth: displayLimitPx(item),
    dominantColor: item.dominantColor,
  };
}

/** The slides in the order the groups show their thumbnails. */
export function gallerySlides(groups: readonly GalleryGroup[]): LightboxSlide[] {
  return groups.flatMap((group) => group.items.map(toSlide));
}
