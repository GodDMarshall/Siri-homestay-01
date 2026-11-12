// Shape of the photograph manifest. `npm run media:build` writes
// src/content/media.generated.ts in this shape from src/content/media.meta.ts,
// assets-src/photos and assets-src/depth. Components only ever read the manifest.

/** A rectangle inside a photograph, as fractions (0 to 1) of its width and height. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type MediaSource = 'site-2016' | 'client-2026';

/** Hand-written facts about one photograph (src/content/media.meta.ts). */
export interface MediaMeta {
  /** Stable key used everywhere in code, e.g. 'ext-wide-dusk'. */
  id: string;
  /** Path under assets-src/photos, e.g. 'site-2016/siri-hs-4260.jpg'. */
  file: string;
  source: MediaSource;
  /** Year the photograph was taken or published. Shown in captions where it matters. */
  year: number;
  /** Text alternative: what a sighted visitor sees, in one sentence. */
  alt: string;
  /** Short visible caption. Must not claim more than the photograph shows. */
  caption: string;
  tags: string[];
  /** Point that must stay in view when the photograph is cropped (fractions). */
  focus: { x: number; y: number };
  /** Named areas, e.g. { door: {...} } for the opening of a doorway. */
  regions?: Record<string, Region>;
  /** True when the largest variant may be enlarged beyond the original pixels (heroes only). */
  allowUpscale?: boolean;
  /** People can be recognised or are visible: needs the client's consent before launch. */
  peopleVisible?: boolean;
}

export interface MediaVariant {
  /** Public URL, e.g. '/media/ext-wide-dusk/1440.avif'. */
  src: string;
  width: number;
  height: number;
}

/** One entry of the generated manifest. */
export interface MediaItem extends MediaMeta {
  /** Pixel size of the original photograph. */
  width: number;
  height: number;
  aspectRatio: number;
  /** Ascending by width. */
  avif: MediaVariant[];
  webp: MediaVariant[];
  /** Largest JPEG, the universal fallback and the Open Graph source. */
  jpeg: MediaVariant;
  /** Depth maps (8-bit greyscale, white = near), ascending by width. */
  depth: MediaVariant[];
  /** Tiny blurred preview as a data URL, shown while the photograph loads. */
  blurDataUrl: string;
  /** Average colour, '#rrggbb', used behind the photograph. */
  dominantColor: string;
}

export type MediaManifest = Record<string, MediaItem>;
