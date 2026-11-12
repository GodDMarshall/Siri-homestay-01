// Builds the web photographs and their manifest: `npm run media:build`.
//
// Reads   src/content/media.meta.ts          hand-written facts, one entry per photograph
//         assets-src/photos/<file>           the originals
//         assets-src/depth/<file>.png        a depth map for each (white = near)
// Writes  public/media/<id>/                 AVIF, WebP, one JPEG, two depth maps
//         public/media/og/                   1200 x 630 social-share images
//         src/content/media.generated.ts     the manifest the site imports
//
// Every file name carries a hash of its own bytes because /media/* is served with
// immutable caching: a changed photograph gets a new URL. Running the script
// twice changes nothing; files left over from an earlier run are removed.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { MEDIA_TAGS, OG_IMAGE_IDS, mediaMeta, type PhotoMeta } from '../src/content/media.meta';
import type { MediaItem, MediaVariant } from '../src/content/media.types';

// npm runs scripts from the project folder on every platform.
const ROOT = process.cwd();
const PHOTO_DIR = path.join(ROOT, 'assets-src', 'photos');
const DEPTH_DIR = path.join(ROOT, 'assets-src', 'depth');
const MEDIA_DIR = path.join(ROOT, 'public', 'media');
const MANIFEST_FILE = path.join(ROOT, 'src', 'content', 'media.generated.ts');
const OG_FOLDER = 'og';

/** Standard widths. The original width is always added as the largest true-pixel variant. */
const PHOTO_WIDTHS = [480, 768, 1080, 1440];
/** A standard width this close to the original adds nothing the original-width file lacks. */
const NEAR_ORIGINAL = 0.95;
/** Hero photographs (allowUpscale) also get this width, capped at MAX_UPSCALE times the original. */
const UPSCALE_WIDTH = 1920;
const MAX_UPSCALE = 1.5;
const DEPTH_WIDTHS = [512, 1024];
const PREVIEW_WIDTH = 24;
const OG_SIZE = { width: 1200, height: 630 };

// Encoder settings, chosen by comparing enlarged crops of the results with the
// originals (roof tiles and foliage, dusk sky, white walls).
//
// AVIF quality is picked per photograph: the highest step whose 1080-wide file
// stays within the byte budget. Plain white rooms cost little and get the top
// step, which keeps their walls free of banding; dense foliage is held at the
// budget instead of ballooning. The 2026 phone photographs are soft and noisy
// already: beyond their smaller budget the extra bytes only preserve that noise.
const AVIF_QUALITY_STEPS = [50, 53, 56, 59, 62, 65, 68];
const AVIF_REFERENCE_WIDTH = 1080;
const AVIF_BUDGET_AT_REFERENCE: Record<PhotoMeta['source'], number> = {
  'site-2016': 140_000,
  'client-2026': 110_000,
};
// Effort 3 is several times faster than 4 and above; at equal quality it gave
// files of the same size that kept the fine grain of the dusk skies better.
const AVIF_EFFORT = 3;
// WebP and JPEG are fallbacks for browsers without AVIF. Their quality follows
// the AVIF step chosen for the photograph (a fixed offset, within these limits),
// so the photographs that are costly in AVIF do not become huge in the fallbacks.
const WEBP_OPTIONS = { effort: 6, smartSubsample: true } as const;
const WEBP_QUALITY = { offset: 5, min: 60, max: 72 };
const JPEG_OPTIONS = { mozjpeg: true, progressive: true } as const;
const JPEG_QUALITY = { offset: 9, min: 70, max: 76 };
/** An enlarged variant holds no detail finer than the original's, so it is encoded a little lower. */
const UPSCALE_QUALITY_DROP = 6;
// Read by link-preview fetchers (WhatsApp, Facebook), which skip very large files:
// at this quality the busiest photograph stays under 200 KB.
const OG_JPEG_OPTIONS = { quality: 84, mozjpeg: true, progressive: true } as const;
const DEPTH_WEBP_OPTIONS = { quality: 92, effort: 6, smartSubsample: true } as const;
/** Depth blur as a fraction of the width: softens edges so displaced pixels do not tear. */
const DEPTH_BLUR = 1 / 400;
/** Very light: restores a little edge contrast after enlarging, without halos. */
const UPSCALE_SHARPEN = { sigma: 0.6, m1: 0.4, m2: 1.0 } as const;

// The AVIF encoder gives different bytes for different thread counts, and the
// default thread count differs between machines. One thread per image keeps the
// file hashes the same everywhere; several images are encoded side by side.
sharp.concurrency(1);
sharp.cache(false);
const PARALLEL_IMAGES = Math.max(1, Math.min(3, os.cpus().length - 1));

interface RawImage {
  data: Buffer;
  info: { width: number; height: number; channels: 1 | 2 | 3 | 4 };
}

interface WrittenFile {
  /** Path under public/media with forward slashes, e.g. 'timber-bed/1080.3fa9c1d2.avif'. */
  relative: string;
  bytes: number;
}

interface BuildResult {
  item: MediaItem;
  files: WrittenFile[];
  avifQuality: number;
}

class BuildError extends Error {}

function hashOf(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex').slice(0, 8);
}

function fromRaw(image: RawImage): Sharp {
  return sharp(image.data, { raw: image.info });
}

async function toRaw(pipeline: Sharp): Promise<RawImage> {
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  return { data, info: { width: info.width, height: info.height, channels: info.channels } };
}

/** Decodes an original: EXIF orientation applied, sRGB, no alpha, no metadata. */
async function loadPhoto(file: string): Promise<RawImage> {
  return toRaw(sharp(file).autoOrient().toColourspace('srgb').removeAlpha());
}

async function resizePhoto(base: RawImage, width: number): Promise<RawImage> {
  if (width === base.info.width) return base;
  const resized = fromRaw(base).resize({ width, kernel: 'lanczos3' });
  return toRaw(width > base.info.width ? resized.sharpen(UPSCALE_SHARPEN) : resized);
}

function encodeAvif(image: RawImage, quality: number): Promise<Buffer> {
  return fromRaw(image)
    .avif({ quality, effort: AVIF_EFFORT, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

function fallbackQuality(
  avifQuality: number,
  rule: { offset: number; min: number; max: number },
): number {
  return Math.max(rule.min, Math.min(rule.max, avifQuality + rule.offset));
}

/** Widths of the true-pixel variants, ascending, ending with the original width. */
function photoWidths(originalWidth: number): number[] {
  const standard = PHOTO_WIDTHS.filter((width) => width <= originalWidth * NEAR_ORIGINAL);
  return [...standard, originalWidth];
}

/** The enlarged hero width, or null when the photograph is already that wide. */
function upscaleWidth(originalWidth: number): number | null {
  const width = Math.min(UPSCALE_WIDTH, Math.floor(originalWidth * MAX_UPSCALE));
  return width > originalWidth ? width : null;
}

/**
 * Finds the highest AVIF quality step whose file at the reference width fits the
 * byte budget. Returns the step and the encodes it made, so none is done twice.
 */
async function chooseAvifQuality(
  reference: RawImage,
  budget: number,
): Promise<{ quality: number; encoded: Map<number, Buffer> }> {
  const encoded = new Map<number, Buffer>();
  let chosen = AVIF_QUALITY_STEPS[0] ?? 50;
  let low = 0;
  let high = AVIF_QUALITY_STEPS.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const quality = AVIF_QUALITY_STEPS[middle];
    if (quality === undefined) break;
    const buffer = await encodeAvif(reference, quality);
    encoded.set(quality, buffer);
    if (buffer.length <= budget) {
      chosen = quality;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return { quality: chosen, encoded };
}

/** The largest crop of the target shape that fits the photograph, centred on the focus point. */
function cropAround(
  width: number,
  height: number,
  target: { width: number; height: number },
  focus: { x: number; y: number },
): { left: number; top: number; width: number; height: number } {
  const scale = Math.max(target.width / width, target.height / height);
  const cropWidth = Math.min(width, Math.round(target.width / scale));
  const cropHeight = Math.min(height, Math.round(target.height / scale));
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, Math.round(value)));
  return {
    left: clamp(focus.x * width - cropWidth / 2, width - cropWidth),
    top: clamp(focus.y * height - cropHeight / 2, height - cropHeight),
    width: cropWidth,
    height: cropHeight,
  };
}

/** Writes a file unless one with the same name (and so the same bytes) is already there. */
async function writeHashed(
  folder: string,
  name: (hash: string) => string,
  buffer: Buffer,
): Promise<WrittenFile> {
  const fileName = name(hashOf(buffer));
  const target = path.join(MEDIA_DIR, folder, fileName);
  const existing = await stat(target).catch(() => null);
  if (!existing || existing.size !== buffer.length) {
    await writeFile(target, buffer);
  }
  return { relative: `${folder}/${fileName}`, bytes: buffer.length };
}

function variantOf(file: WrittenFile, image: RawImage): MediaVariant {
  return { src: `/media/${file.relative}`, width: image.info.width, height: image.info.height };
}

async function buildPhoto(meta: PhotoMeta): Promise<BuildResult> {
  const base = await loadPhoto(path.join(PHOTO_DIR, meta.file));
  const { width, height } = base.info;
  await mkdir(path.join(MEDIA_DIR, meta.id), { recursive: true });

  const widths = photoWidths(width);
  const enlarged = meta.allowUpscale ? upscaleWidth(width) : null;
  if (enlarged !== null) widths.push(enlarged);

  const referenceWidth = widths.includes(AVIF_REFERENCE_WIDTH)
    ? AVIF_REFERENCE_WIDTH
    : Math.max(...widths.filter((candidate) => candidate <= AVIF_REFERENCE_WIDTH));
  // The budget is stated for a 1080-wide file and scales with the area.
  const budget =
    AVIF_BUDGET_AT_REFERENCE[meta.source] * (referenceWidth / AVIF_REFERENCE_WIDTH) ** 2;
  const { quality: avifQuality, encoded: referenceEncodes } = await chooseAvifQuality(
    await resizePhoto(base, referenceWidth),
    budget,
  );

  const files: WrittenFile[] = [];
  const avif: MediaVariant[] = [];
  const webp: MediaVariant[] = [];
  let jpeg: MediaVariant | undefined;
  for (const variantWidth of widths) {
    const image = await resizePhoto(base, variantWidth);
    const qualityDrop = variantWidth > width ? UPSCALE_QUALITY_DROP : 0;
    const avifBuffer =
      (variantWidth === referenceWidth ? referenceEncodes.get(avifQuality) : undefined) ??
      (await encodeAvif(image, avifQuality - qualityDrop));
    const avifFile = await writeHashed(
      meta.id,
      (hash) => `${variantWidth}.${hash}.avif`,
      avifBuffer,
    );
    const webpFile = await writeHashed(
      meta.id,
      (hash) => `${variantWidth}.${hash}.webp`,
      await fromRaw(image)
        .webp({
          ...WEBP_OPTIONS,
          quality: fallbackQuality(avifQuality, WEBP_QUALITY) - qualityDrop,
        })
        .toBuffer(),
    );
    files.push(avifFile, webpFile);
    avif.push(variantOf(avifFile, image));
    webp.push(variantOf(webpFile, image));

    if (variantWidth === widths[widths.length - 1]) {
      const jpegFile = await writeHashed(
        meta.id,
        (hash) => `${variantWidth}.${hash}.jpg`,
        await fromRaw(image)
          .jpeg({
            ...JPEG_OPTIONS,
            quality: fallbackQuality(avifQuality, JPEG_QUALITY) - qualityDrop,
          })
          .toBuffer(),
      );
      files.push(jpegFile);
      jpeg = variantOf(jpegFile, image);
    }
  }
  if (!jpeg) throw new BuildError(`${meta.id}: no variant was produced.`);

  const depthFile = depthPathFor(meta);
  const depthBase = await toRaw(sharp(depthFile).autoOrient().greyscale());
  const depthRatio = depthBase.info.width / depthBase.info.height;
  if (Math.abs(depthRatio - width / height) > 0.01) {
    throw new BuildError(
      `${meta.id}: the depth map ${path.relative(ROOT, depthFile)} is ` +
        `${depthBase.info.width} x ${depthBase.info.height}, which is not the shape of the ` +
        `photograph (${width} x ${height}). Regenerate the depth map from this photograph.`,
    );
  }
  const depth: MediaVariant[] = [];
  for (const depthWidth of DEPTH_WIDTHS) {
    const image = await toRaw(
      fromRaw(depthBase)
        .resize({
          width: depthWidth,
          height: Math.round((depthWidth * height) / width),
          fit: 'fill',
        })
        .blur(depthWidth * DEPTH_BLUR),
    );
    const file = await writeHashed(
      meta.id,
      (hash) => `depth-${depthWidth}.${hash}.webp`,
      await fromRaw(image).webp(DEPTH_WEBP_OPTIONS).toBuffer(),
    );
    files.push(file);
    depth.push(variantOf(file, image));
  }

  const tiny = await toRaw(fromRaw(base).resize({ width: PREVIEW_WIDTH, kernel: 'cubic' }));
  const preview = await fromRaw(tiny).blur(0.8).webp({ quality: 50, effort: 6 }).toBuffer();
  const { channels } = await fromRaw(tiny).stats();
  const dominantColor = `#${channels
    .slice(0, 3)
    .map((channel) => Math.round(channel.mean).toString(16).padStart(2, '0'))
    .join('')}`;

  const item: MediaItem = {
    ...meta,
    width,
    height,
    aspectRatio: Math.round((width / height) * 10000) / 10000,
    avif,
    webp,
    jpeg,
    depth,
    blurDataUrl: `data:image/webp;base64,${preview.toString('base64')}`,
    dominantColor,
  };
  return { item, files, avifQuality };
}

async function buildOgImage(
  meta: PhotoMeta,
): Promise<{ file: WrittenFile; image: { src: string; width: number; height: number } }> {
  const base = await loadPhoto(path.join(PHOTO_DIR, meta.file));
  const crop = cropAround(base.info.width, base.info.height, OG_SIZE, meta.focus);
  const buffer = await fromRaw(base)
    .extract(crop)
    .resize({ ...OG_SIZE, fit: 'fill', kernel: 'lanczos3' })
    .jpeg(OG_JPEG_OPTIONS)
    .toBuffer();
  const file = await writeHashed(OG_FOLDER, (hash) => `${meta.id}.${hash}.jpg`, buffer);
  return { file, image: { src: `/media/${file.relative}`, ...OG_SIZE } };
}

function depthPathFor(meta: PhotoMeta): string {
  const parsed = path.parse(meta.file);
  return path.join(DEPTH_DIR, parsed.dir, `${parsed.name}.png`);
}

/** Stops with one message naming everything that is wrong with the inputs. */
function checkInputs(): void {
  if (!existsSync(PHOTO_DIR)) {
    throw new BuildError(
      `Cannot find ${path.relative(ROOT, PHOTO_DIR) || PHOTO_DIR} in ${ROOT}. ` +
        'Run this from the project folder: npm run media:build',
    );
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const meta of mediaMeta) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.id) || meta.id === OG_FOLDER) {
      problems.push(`"${meta.id}": an id is lower-case letters, digits and hyphens (not "og").`);
    }
    if (seen.has(meta.id)) problems.push(`"${meta.id}": this id is used more than once.`);
    seen.add(meta.id);
    const photo = path.join(PHOTO_DIR, meta.file);
    if (!existsSync(photo)) {
      problems.push(`${meta.id}: the original is missing: ${path.relative(ROOT, photo)}`);
    }
    const depth = depthPathFor(meta);
    if (!existsSync(depth)) {
      problems.push(`${meta.id}: the depth map is missing: ${path.relative(ROOT, depth)}`);
    }
  }
  for (const id of OG_IMAGE_IDS) {
    if (!seen.has(id)) problems.push(`OG_IMAGE_IDS names "${id}", which is not in mediaMeta.`);
  }
  if (problems.length > 0) {
    throw new BuildError(
      `media:build cannot start. Fix src/content/media.meta.ts or add the files:\n  ` +
        problems.join('\n  '),
    );
  }
}

/** Removes everything under public/media that this run did not produce. */
async function removeStale(keep: Set<string>, folders: Set<string>): Promise<number> {
  let removed = 0;
  for (const entry of await readdir(MEDIA_DIR, { withFileTypes: true })) {
    const entryPath = path.join(MEDIA_DIR, entry.name);
    if (!entry.isDirectory() || !folders.has(entry.name)) {
      await rm(entryPath, { recursive: true, force: true });
      removed += 1;
      continue;
    }
    for (const file of await readdir(entryPath, { withFileTypes: true })) {
      if (file.isDirectory() || !keep.has(`${entry.name}/${file.name}`)) {
        await rm(path.join(entryPath, file.name), { recursive: true, force: true });
        removed += 1;
      }
    }
  }
  return removed;
}

async function mapInParallel<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item !== undefined) results[index] = await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

// --- Writing the manifest as TypeScript -------------------------------------

/** Control characters and the two Unicode line separators would break a quoted literal. */
function hasControlCharacter(text: string): boolean {
  return Array.from(text).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x2028 || code === 0x2029;
  });
}

function quote(text: string): string {
  return hasControlCharacter(text)
    ? JSON.stringify(text)
    : `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function propertyName(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : quote(name);
}

function isFlat(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  const values = Array.isArray(value) ? value : Object.values(value);
  return values.every((entry) => entry === null || typeof entry !== 'object');
}

/** Objects and arrays without nesting go on one line, so each variant is one line of a diff. */
function toSource(value: unknown, indent = ''): string {
  if (typeof value === 'string') return quote(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || typeof value !== 'object') {
    throw new BuildError(`The manifest cannot hold a value of type ${typeof value}.`);
  }
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (isFlat(value)) return `[${value.map((entry) => toSource(entry)).join(', ')}]`;
    return `[\n${value.map((entry) => `${inner}${toSource(entry, inner)},\n`).join('')}${indent}]`;
  }
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
  if (isFlat(value)) {
    return `{ ${entries.map(([key, entry]) => `${propertyName(key)}: ${toSource(entry)}`).join(', ')} }`;
  }
  return `{\n${entries
    .map(([key, entry]) => `${inner}${propertyName(key)}: ${toSource(entry, inner)},\n`)
    .join('')}${indent}}`;
}

function manifestSource(
  items: MediaItem[],
  ogImages: Record<string, { src: string; width: number; height: number }>,
): string {
  const manifest = Object.fromEntries(items.map((item) => [item.id, item]));
  return [
    '// GENERATED FILE: do not edit by hand, changes are overwritten.',
    '// Written by scripts/media-build.ts from src/content/media.meta.ts,',
    '// assets-src/photos and assets-src/depth. To regenerate: npm run media:build',
    '// Import src/content/media.ts instead of this file.',
    "import type { MediaManifest } from './media.types';",
    '',
    '/** Every photograph, in the order of docs/source/PHOTO_CATALOG.md. */',
    `export const media = ${toSource(manifest)} satisfies MediaManifest;`,
    '',
    '/** 1200 x 630 social-share images. The first is the site default. */',
    `export const ogImages = ${toSource(ogImages)} as const;`,
    '',
    '/** The tag vocabulary of src/content/media.meta.ts. */',
    `export const mediaTags = ${toSource([...MEDIA_TAGS])} as const;`,
    '',
  ].join('\n');
}

// --- Report -----------------------------------------------------------------

function kilobytes(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

function printTable(rows: string[][]): void {
  const widths = rows.reduce<number[]>(
    (max, row) => row.map((cell, index) => Math.max(max[index] ?? 0, cell.length)),
    [],
  );
  for (const row of rows) {
    console.log(
      row
        .map((cell, index) => cell.padEnd(widths[index] ?? 0))
        .join('  ')
        .trimEnd(),
    );
  }
}

async function main(): Promise<void> {
  const started = Date.now();
  checkInputs();
  await mkdir(path.join(MEDIA_DIR, OG_FOLDER), { recursive: true });

  console.log(`Building ${mediaMeta.length} photographs, ${PARALLEL_IMAGES} at a time ...`);
  const results = await mapInParallel(mediaMeta, PARALLEL_IMAGES, async (meta) => {
    const result = await buildPhoto(meta);
    console.log(`  ${meta.id}`);
    return result;
  });

  const ogImages: Record<string, { src: string; width: number; height: number }> = {};
  const ogFiles: WrittenFile[] = [];
  for (const id of OG_IMAGE_IDS) {
    const meta = mediaMeta.find((entry) => entry.id === id);
    if (!meta) continue;
    const { file, image } = await buildOgImage(meta);
    ogImages[id] = image;
    ogFiles.push(file);
  }

  const allFiles = [...results.flatMap((result) => result.files), ...ogFiles];
  const removed = await removeStale(
    new Set(allFiles.map((file) => file.relative)),
    new Set([...mediaMeta.map((meta) => meta.id), OG_FOLDER]),
  );

  const source = manifestSource(
    results.map((result) => result.item),
    ogImages,
  );
  const previous = await readFile(MANIFEST_FILE, 'utf8').catch(() => null);
  if (previous !== source) await writeFile(MANIFEST_FILE, source, 'utf8');

  const sizeOf = (files: WrittenFile[], test: (name: string) => boolean) =>
    files.filter((file) => test(file.relative)).reduce((sum, file) => sum + file.bytes, 0);
  const rows = [
    ['id', 'original', 'widths', 'avif q', 'avif 1080', 'avif', 'webp', 'jpeg', 'depth', 'total'],
  ];
  for (const { item, files, avifQuality } of results) {
    const reference = files.find((file) =>
      new RegExp(`/${AVIF_REFERENCE_WIDTH}\\.[0-9a-f]+\\.avif$`).test(file.relative),
    );
    rows.push([
      item.id,
      `${item.width} x ${item.height}`,
      item.avif.map((variant) => variant.width).join(' '),
      String(avifQuality),
      reference ? kilobytes(reference.bytes) : '-',
      kilobytes(sizeOf(files, (name) => name.endsWith('.avif'))),
      kilobytes(sizeOf(files, (name) => name.endsWith('.webp') && !name.includes('/depth-'))),
      kilobytes(sizeOf(files, (name) => name.endsWith('.jpg'))),
      kilobytes(sizeOf(files, (name) => name.includes('/depth-'))),
      kilobytes(sizeOf(files, () => true)),
    ]);
  }
  console.log('');
  printTable(rows);
  console.log('');
  for (const file of ogFiles)
    console.log(`social-share image  ${file.relative}  ${kilobytes(file.bytes)}`);

  const totalBytes = allFiles.reduce((sum, file) => sum + file.bytes, 0);
  console.log('');
  console.log(
    `public/media: ${allFiles.length} files, ${(totalBytes / (1024 * 1024)).toFixed(1)} MB` +
      (removed > 0 ? ` (${removed} stale ${removed === 1 ? 'entry' : 'entries'} removed)` : ''),
  );
  console.log(
    `${path.relative(ROOT, MANIFEST_FILE)} ${previous === source ? 'is unchanged' : 'written'}. ` +
      `Done in ${Math.round((Date.now() - started) / 1000)} s.`,
  );
}

main().catch((error) => {
  console.error(error instanceof BuildError ? error.message : error);
  process.exit(1);
});
