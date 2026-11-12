import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OG_IMAGE_ID,
  MEDIA_TAGS,
  allMedia,
  findMedia,
  getMedia,
  isMediaId,
  media,
  mediaByTag,
  ogImage,
  pickVariant,
  toSrcSet,
  type MediaItem,
  type MediaVariant,
} from '@/content/media';
import { ogImages } from '@/content/media.generated';
import { MEDIA_TAGS as META_TAGS, OG_IMAGE_IDS, mediaMeta } from '@/content/media.meta';

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const MEDIA_DIR = path.join(PUBLIC_DIR, 'media');

/** Ids and files as listed in the two photograph tables of the catalogue. */
function catalogueRows(): { id: string; file: string }[] {
  const text = readFileSync(path.join(ROOT, 'docs', 'source', 'PHOTO_CATALOG.md'), 'utf8');
  const rows: { id: string; file: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    // Columns may be padded with spaces (Prettier aligns Markdown tables).
    const match = /^\|\s*`([a-z0-9-]+)`\s*\|\s*((?:site-2016|client-2026)\/\S+)\s*\|/.exec(line);
    if (match?.[1] && match[2]) rows.push({ id: match[1], file: match[2] });
  }
  return rows;
}

function diskPath(src: string): string {
  return path.join(PUBLIC_DIR, ...src.split('/').filter(Boolean));
}

function photoVariants(item: MediaItem): MediaVariant[] {
  return [...item.avif, ...item.webp, item.jpeg];
}

const TIME_OF_DAY = ['day', 'dusk', 'night'];
const HERO_IDS = [
  'ext-wide-dusk',
  'ext-wide-day',
  'ext-villas-day',
  'ext-path-night',
  'ext-courtyard-dusk',
  'ext-entrance',
  'ext-door-path',
  'timber-bed',
  'garden-bed',
  'white-bed',
];

describe('photograph catalogue and meta file', () => {
  const rows = catalogueRows();

  it('reads all thirty photographs from the catalogue', () => {
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map((row) => row.id)).size).toBe(30);
  });

  it('has every catalogue id exactly once, in catalogue order, with the catalogue file', () => {
    expect(mediaMeta.map((meta) => meta.id)).toEqual(rows.map((row) => row.id));
    expect(mediaMeta.map((meta) => meta.file)).toEqual(rows.map((row) => row.file));
  });

  it('takes the source and year from the folder of the original', () => {
    for (const meta of mediaMeta) {
      expect(meta.file.startsWith(`${meta.source}/`), meta.id).toBe(true);
      expect(meta.year, meta.id).toBe(meta.source === 'site-2016' ? 2016 : 2026);
    }
  });

  it('describes every photograph in one sentence under 160 characters', () => {
    for (const meta of mediaMeta) {
      expect(meta.alt.trim(), meta.id).toBe(meta.alt);
      expect(meta.alt.length, meta.id).toBeGreaterThan(20);
      expect(meta.alt.length, meta.id).toBeLessThan(160);
      expect(meta.alt.endsWith('.'), meta.id).toBe(true);
      expect(meta.alt.slice(0, -1), meta.id).not.toMatch(/[.!?]\s/);
    }
  });

  it('keeps captions short, dated and free of claims about the present', () => {
    for (const meta of mediaMeta) {
      expect(meta.caption.length, meta.id).toBeGreaterThan(5);
      expect(meta.caption.length, meta.id).toBeLessThanOrEqual(60);
      expect(meta.caption.endsWith(`, ${meta.year}`), meta.id).toBe(true);
      expect(`${meta.caption} ${meta.alt}`, meta.id).not.toMatch(
        /\b(today|now|currently|nestled|stunning|beautiful|luxur\w*|cos[yi]\w*|perfect)\b/i,
      );
    }
  });

  it('uses only the fixed tags, with exactly one time of day', () => {
    expect(MEDIA_TAGS).toEqual(META_TAGS);
    for (const meta of mediaMeta) {
      expect(meta.tags.length, meta.id).toBeGreaterThan(1);
      expect(new Set(meta.tags).size, meta.id).toBe(meta.tags.length);
      for (const tag of meta.tags) expect(META_TAGS, meta.id).toContain(tag);
      expect(
        meta.tags.filter((tag) => TIME_OF_DAY.includes(tag)),
        meta.id,
      ).toHaveLength(1);
      expect(
        meta.tags.filter((tag) => tag === 'exterior' || tag === 'interior'),
        meta.id,
      ).toHaveLength(1);
    }
  });

  it('keeps focus points and regions inside the photograph, with positive size', () => {
    for (const meta of mediaMeta) {
      for (const value of [meta.focus.x, meta.focus.y]) {
        expect(value, meta.id).toBeGreaterThanOrEqual(0);
        expect(value, meta.id).toBeLessThanOrEqual(1);
      }
      for (const [name, region] of Object.entries(meta.regions ?? {})) {
        const label = `${meta.id}.${name}`;
        expect(region.x, label).toBeGreaterThanOrEqual(0);
        expect(region.y, label).toBeGreaterThanOrEqual(0);
        expect(region.w, label).toBeGreaterThan(0);
        expect(region.h, label).toBeGreaterThan(0);
        expect(region.x + region.w, label).toBeLessThanOrEqual(1 + 1e-9);
        expect(region.y + region.h, label).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('names the regions the doorway transition and the room pages rely on', () => {
    const regionNames = Object.fromEntries(
      mediaMeta.map((meta) => [meta.id, Object.keys(meta.regions ?? {}).sort()]),
    );
    expect(regionNames['ext-entrance']).toEqual(['door', 'window']);
    for (const id of ['ext-door-path', 'ext-path-night', 'garden-door-view', 'rose-door-view']) {
      expect(regionNames[id], id).toEqual(['door']);
    }
    for (const id of ['timber-bed', 'garden-bed', 'white-bed']) {
      expect(regionNames[id], id).toEqual(['bed']);
    }
  });

  it('allows enlarging only the hero photographs, never a phone photograph', () => {
    const enlarged = mediaMeta.filter((meta) => meta.allowUpscale).map((meta) => meta.id);
    expect([...enlarged].sort()).toEqual([...HERO_IDS].sort());
    for (const meta of mediaMeta) {
      if (meta.source === 'client-2026') expect(meta.allowUpscale, meta.id).toBeUndefined();
    }
  });

  it('flags the photographs in which people can be seen', () => {
    const flagged = mediaMeta.filter((meta) => meta.peopleVisible).map((meta) => meta.id);
    expect(flagged).toContain('ext-courtyard-dusk');
    expect(flagged).toContain('timber-bed');
  });
});

describe('generated manifest', () => {
  it('matches the meta file: same ids in the same order, same facts', () => {
    expect(Object.keys(media)).toEqual(mediaMeta.map((meta) => meta.id));
    for (const meta of mediaMeta) {
      const item = findMedia(meta.id);
      expect(item, meta.id).toBeDefined();
      expect(item, meta.id).toMatchObject(meta);
      expect(item?.alt, meta.id).toBe(meta.alt);
      expect(Object.hasOwn(item ?? {}, 'regions'), meta.id).toBe(meta.regions !== undefined);
      expect(item?.allowUpscale, meta.id).toBe(meta.allowUpscale);
      expect(item?.peopleVisible, meta.id).toBe(meta.peopleVisible);
    }
  });

  it('records the pixel size of each original', async () => {
    for (const item of allMedia) {
      const original = await sharp(path.join(ROOT, 'assets-src', 'photos', item.file)).metadata();
      expect([item.width, item.height], item.id).toEqual([original.width, original.height]);
      expect(item.aspectRatio, item.id).toBeCloseTo(item.width / item.height, 3);
    }
  });

  it('lists variants in ascending width, the same widths in AVIF and WebP', () => {
    for (const item of allMedia) {
      const widths = item.avif.map((variant) => variant.width);
      expect(widths.length, item.id).toBeGreaterThanOrEqual(2);
      expect(widths, item.id).toEqual([...new Set(widths)].sort((a, b) => a - b));
      expect(
        item.webp.map((variant) => variant.width),
        item.id,
      ).toEqual(widths);
      expect(widths, item.id).toContain(item.width);
      expect(item.jpeg.width, item.id).toBe(widths[widths.length - 1]);
      expect(
        item.depth.map((variant) => variant.width),
        item.id,
      ).toEqual([512, 1024]);
    }
  });

  it('never exceeds the allowed width', () => {
    for (const item of allMedia) {
      const allowed = item.allowUpscale ? Math.min(1920, Math.floor(item.width * 1.5)) : item.width;
      for (const variant of photoVariants(item)) {
        expect(variant.width, variant.src).toBeLessThanOrEqual(allowed);
      }
      const largest = item.avif[item.avif.length - 1]?.width;
      expect(largest, item.id).toBe(item.allowUpscale ? allowed : item.width);
    }
  });

  it('keeps the shape of the photograph in every variant and depth map', () => {
    for (const item of allMedia) {
      for (const variant of [...photoVariants(item), ...item.depth]) {
        const expectedHeight = (variant.width * item.height) / item.width;
        expect(Math.abs(variant.height - expectedHeight), variant.src).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives every file a content hash in its name and the right extension', () => {
    for (const item of allMedia) {
      const prefix = `/media/${item.id}/`;
      for (const variant of item.avif) {
        expect(variant.src, item.id).toMatch(
          new RegExp(`^${prefix}${variant.width}\\.[0-9a-f]{8}\\.avif$`),
        );
      }
      for (const variant of item.webp) {
        expect(variant.src, item.id).toMatch(
          new RegExp(`^${prefix}${variant.width}\\.[0-9a-f]{8}\\.webp$`),
        );
      }
      expect(item.jpeg.src, item.id).toMatch(
        new RegExp(`^${prefix}${item.jpeg.width}\\.[0-9a-f]{8}\\.jpg$`),
      );
      for (const variant of item.depth) {
        expect(variant.src, item.id).toMatch(
          new RegExp(`^${prefix}depth-${variant.width}\\.[0-9a-f]{8}\\.webp$`),
        );
      }
    }
  });

  it('carries a small blurred preview and a dominant colour', () => {
    for (const item of allMedia) {
      expect(item.blurDataUrl, item.id).toMatch(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/);
      expect(item.blurDataUrl.length, item.id).toBeLessThan(600);
      expect(item.dominantColor, item.id).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('has a 1200 x 630 social-share image for the site default and the three beds', () => {
    expect(Object.keys(ogImages)).toEqual([...OG_IMAGE_IDS]);
    expect(Object.keys(ogImages)).toEqual([
      'ext-wide-dusk',
      'timber-bed',
      'garden-bed',
      'white-bed',
    ]);
    for (const [id, image] of Object.entries(ogImages)) {
      expect(image.src, id).toMatch(new RegExp(`^/media/og/${id}\\.[0-9a-f]{8}\\.jpg$`));
      expect([image.width, image.height], id).toEqual([1200, 630]);
    }
  });
});

describe('files in public/media', () => {
  const referenced = new Map<string, { width: number; height: number; format: string }>();
  for (const item of allMedia) {
    for (const variant of item.avif) referenced.set(variant.src, { ...variant, format: 'heif' });
    for (const variant of [...item.webp, ...item.depth]) {
      referenced.set(variant.src, { ...variant, format: 'webp' });
    }
    referenced.set(item.jpeg.src, { ...item.jpeg, format: 'jpeg' });
  }
  for (const image of Object.values(ogImages))
    referenced.set(image.src, { ...image, format: 'jpeg' });

  it('has every referenced file on disk, and it is not empty', () => {
    for (const src of referenced.keys()) {
      expect(existsSync(diskPath(src)), src).toBe(true);
      expect(statSync(diskPath(src)).size, src).toBeGreaterThan(200);
    }
  });

  it('holds nothing the manifest does not reference', () => {
    const onDisk: string[] = [];
    for (const folder of readdirSync(MEDIA_DIR, { withFileTypes: true })) {
      expect(folder.isDirectory(), folder.name).toBe(true);
      for (const file of readdirSync(path.join(MEDIA_DIR, folder.name))) {
        onDisk.push(`/media/${folder.name}/${file}`);
      }
    }
    expect(onDisk.sort()).toEqual([...referenced.keys()].sort());
  });

  it('holds images of the stated format and size, without embedded metadata', async () => {
    for (const [src, expected] of referenced) {
      const actual = await sharp(diskPath(src)).metadata();
      expect([actual.format, actual.width, actual.height], src).toEqual([
        expected.format,
        expected.width,
        expected.height,
      ]);
      expect(actual.exif, src).toBeUndefined();
      expect(actual.icc, src).toBeUndefined();
      expect(actual.xmp, src).toBeUndefined();
    }
  });
});

describe('media helpers', () => {
  it('lists all photographs in catalogue order', () => {
    expect(allMedia.map((item) => item.id)).toEqual(mediaMeta.map((meta) => meta.id));
  });

  it('gets a photograph by id and finds one from a plain string', () => {
    expect(getMedia('ext-wide-dusk').file).toBe('site-2016/siri-hs-4260.jpg');
    expect(findMedia('timber-bed')).toBe(getMedia('timber-bed'));
    expect(findMedia('no-such-photograph')).toBeUndefined();
    expect(findMedia('toString')).toBeUndefined();
    expect(isMediaId('dining')).toBe(true);
    expect(isMediaId('constructor')).toBe(false);
  });

  it('filters by tag in catalogue order', () => {
    expect(mediaByTag('parking').map((item) => item.id)).toEqual([
      'lawn-parasol',
      'parking-a',
      'parking-b',
    ]);
    expect(mediaByTag('bathroom').map((item) => item.id)).toEqual([
      'bath-beige',
      'bath-grey',
      'bath-slate',
    ]);
    for (const tag of MEDIA_TAGS) expect(mediaByTag(tag).length, tag).toBeGreaterThan(0);
  });

  it('returns the social-share image, falling back to the site default', () => {
    expect(DEFAULT_OG_IMAGE_ID).toBe('ext-wide-dusk');
    expect(ogImage()).toBe(ogImages['ext-wide-dusk']);
    expect(ogImage('garden-bed')).toBe(ogImages['garden-bed']);
    expect(ogImage('dining')).toBe(ogImages['ext-wide-dusk']);
    expect(ogImage('hasOwnProperty')).toBe(ogImages['ext-wide-dusk']);
  });

  it('builds a srcset string', () => {
    expect(
      toSrcSet([
        { src: '/a.avif', width: 480, height: 320 },
        { src: '/b.avif', width: 768, height: 512 },
      ]),
    ).toBe('/a.avif 480w, /b.avif 768w');
  });

  it('picks the smallest variant that covers the target width', () => {
    const variants = getMedia('ext-wide-dusk').avif;
    expect(variants.map((variant) => variant.width)).toEqual([480, 768, 1080, 1348, 1920]);
    expect(pickVariant(variants, 1).width).toBe(480);
    expect(pickVariant(variants, 480).width).toBe(480);
    expect(pickVariant(variants, 481).width).toBe(768);
    expect(pickVariant(variants, 1080).width).toBe(1080);
    expect(pickVariant(variants, 1500).width).toBe(1920);
    expect(pickVariant(variants, 4000).width).toBe(1920);
  });

  it('respects a maximum width, and never returns nothing', () => {
    const variants = getMedia('ext-wide-dusk').avif;
    expect(pickVariant(variants, 1500, 1400).width).toBe(1348);
    expect(pickVariant(variants, 900, 1024).width).toBe(768);
    expect(pickVariant(variants, 900, 100).width).toBe(480);
    expect(pickVariant(getMedia('timber-bed').depth, 700, 1024).width).toBe(1024);
    expect(pickVariant([...variants].reverse(), 700).width).toBe(768);
    expect(() => pickVariant([], 700)).toThrow();
  });
});
