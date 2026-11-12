import { describe, expect, it } from 'vitest';
import { displayLimitPx, fullWidthSizes, UPSCALE_LIMIT } from '@/components/content/display-limit';
import {
  GALLERY_PATH,
  galleryGroups,
  galleryHref,
  gallerySlides,
  gallerySummary,
  isMediaTag,
  parseTagParam,
  photographCount,
  tagFilters,
  tagLabel,
} from '@/components/content/gallery';
import { positionLabel, wrapIndex } from '@/components/content/lightbox-model';
import { MEDIA_TAGS, allMedia, mediaByTag } from '@/content/media';

describe('display limits (docs/source/PHOTO_CATALOG.md)', () => {
  it('lets a 2016 photograph grow to one and a half times its pixel width', () => {
    expect(UPSCALE_LIMIT).toBe(1.5);
    expect(displayLimitPx({ source: 'site-2016', width: 1348 })).toBe(2022);
    expect(displayLimitPx({ source: 'site-2016', width: 787 })).toBe(1180);
  });

  it('never shows a phone photograph above its own size', () => {
    expect(displayLimitPx({ source: 'client-2026', width: 1600 })).toBe(1600);
  });

  it('stops the browser from fetching more than the limit for a full-width photograph', () => {
    expect(fullWidthSizes({ source: 'site-2016', width: 1348 })).toBe(
      '(min-width: 2022px) 2022px, 100vw',
    );
  });

  it('holds for every photograph of the manifest: no file is larger than its limit', () => {
    expect(allMedia).toHaveLength(30);
    const phone = allMedia.filter((item) => item.source === 'client-2026');
    expect(phone).toHaveLength(7);
    for (const item of allMedia) {
      const limit = displayLimitPx(item);
      expect(item.jpeg.width, `${item.id} JPEG`).toBeLessThanOrEqual(limit);
      for (const variant of [...item.avif, ...item.webp]) {
        expect(variant.width, `${item.id} ${variant.src}`).toBeLessThanOrEqual(limit);
      }
    }
    for (const item of phone) {
      expect(displayLimitPx(item)).toBe(item.width);
    }
  });
});

describe('the gallery filter', () => {
  it('reads the tag from the query and ignores anything that is not a tag', () => {
    expect(parseTagParam(undefined)).toBeNull();
    expect(parseTagParam('lawn')).toBe('lawn');
    expect(parseTagParam(' Lawn ')).toBe('lawn');
    expect(parseTagParam(['night', 'day'])).toBe('night');
    expect(parseTagParam('')).toBeNull();
    expect(parseTagParam('pond')).toBeNull();
    expect(parseTagParam('<script>')).toBeNull();
    expect(parseTagParam([])).toBeNull();
  });

  it('knows the tags of the manifest and no others', () => {
    for (const tag of MEDIA_TAGS) expect(isMediaTag(tag)).toBe(true);
    expect(isMediaTag('all')).toBe(false);
  });

  it('labels tags in sentence case and links them with a ?tag= query', () => {
    expect(tagLabel('exterior')).toBe('Exterior');
    expect(galleryHref('exterior')).toBe('/gallery?tag=exterior');
    expect(galleryHref(null)).toBe(GALLERY_PATH);
  });

  it('offers every tag once, with the number of photographs it shows', () => {
    const filters = tagFilters(null);
    expect(filters.all).toMatchObject({ tag: null, count: 30, href: '/gallery', current: true });
    const offered = [...filters.subjects, ...filters.light];
    expect(offered.map((filter) => filter.tag)).toEqual(expect.arrayContaining([...MEDIA_TAGS]));
    expect(offered).toHaveLength(MEDIA_TAGS.length);
    for (const filter of offered) {
      expect(filter.tag).not.toBeNull();
      if (filter.tag) expect(filter.count).toBe(mediaByTag(filter.tag).length);
      expect(filter.count).toBeGreaterThan(0);
      expect(filter.current).toBe(false);
    }
  });

  it('keeps the three kinds of light apart, and they cover every photograph exactly once', () => {
    const { light } = tagFilters(null);
    expect(light.map((filter) => filter.tag)).toEqual(['day', 'dusk', 'night']);
    expect(light.reduce((sum, filter) => sum + filter.count, 0)).toBe(allMedia.length);
  });

  it('marks only the active filter as current', () => {
    const filters = tagFilters('lawn');
    expect(filters.all.current).toBe(false);
    const current = [...filters.subjects, ...filters.light].filter((filter) => filter.current);
    expect(current.map((filter) => filter.tag)).toEqual(['lawn']);
  });
});

describe('the gallery groups', () => {
  it('shows every photograph once when nothing is filtered, outside first', () => {
    const groups = galleryGroups(null);
    expect(groups.map((group) => group.heading)).toEqual(['Outside', 'Inside']);
    const ids = groups.flatMap((group) => group.items.map((item) => item.id));
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    expect([...ids].sort()).toEqual(allMedia.map((item) => item.id).sort());
  });

  it('shows one group holding exactly the photographs of the tag, in catalogue order', () => {
    for (const tag of MEDIA_TAGS) {
      const groups = galleryGroups(tag);
      expect(groups).toHaveLength(1);
      expect(groups[0]?.heading).toBe(tagLabel(tag));
      expect(groups[0]?.items.map((item) => item.id)).toEqual(
        allMedia.filter((item) => item.tags.includes(tag)).map((item) => item.id),
      );
    }
  });

  it('changes the set when the filter changes', () => {
    const bathrooms = galleryGroups('bathroom')[0]?.items.map((item) => item.id);
    expect(bathrooms).toEqual(['bath-beige', 'bath-grey', 'bath-slate']);
    expect(galleryGroups('parking')[0]?.items.map((item) => item.id)).toEqual([
      'lawn-parasol',
      'parking-a',
      'parking-b',
    ]);
  });

  it('says in words what is showing', () => {
    expect(gallerySummary(null)).toBe('Showing all 30 photographs.');
    expect(gallerySummary('bathroom')).toBe('Showing 3 of 30 photographs: Bathroom.');
    expect(photographCount(1)).toBe('1 photograph');
    expect(photographCount(17)).toBe('17 photographs');
  });
});

describe('the lightbox slides', () => {
  it('follow the order of the thumbnails and carry what the viewer shows', () => {
    const groups = galleryGroups(null);
    const slides = gallerySlides(groups);
    expect(slides.map((slide) => slide.id)).toEqual(
      groups.flatMap((group) => group.items.map((item) => item.id)),
    );
    for (const slide of slides) {
      const item = allMedia.find((candidate) => candidate.id === slide.id);
      expect(item).toBeDefined();
      if (!item) continue;
      expect(slide.caption).toBe(item.caption);
      expect(slide.alt).toBe(item.alt);
      expect(slide.src).toBe(item.jpeg.src);
      expect(slide.maxWidth).toBe(displayLimitPx(item));
      expect(slide.avifSrcSet).toContain('.avif ');
      expect(slide.webpSrcSet).toContain('.webp ');
    }
  });

  it('turn in a ring: past the last photograph comes the first', () => {
    expect(wrapIndex(0, 1, 30)).toBe(1);
    expect(wrapIndex(29, 1, 30)).toBe(0);
    expect(wrapIndex(0, -1, 30)).toBe(29);
    expect(wrapIndex(0, -1, 1)).toBe(0);
    expect(wrapIndex(0, 1, 0)).toBe(0);
  });

  it('name a position as people count, from one', () => {
    expect(positionLabel(0, 30)).toBe('Photograph 1 of 30');
    expect(positionLabel(29, 30)).toBe('Photograph 30 of 30');
  });
});
