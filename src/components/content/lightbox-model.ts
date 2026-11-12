// The lightbox's own small model. Kept apart from gallery.ts, which reads the whole
// photograph manifest: the browser only needs the slides it is given.

/** The attribute on a thumbnail link that names the slide it opens. */
export const SLIDE_ATTRIBUTE = 'data-slide';

/** What the lightbox needs to show one photograph: plain data, safe to send to the browser. */
export interface LightboxSlide {
  id: string;
  alt: string;
  caption: string;
  /** The JPEG fallback. */
  src: string;
  width: number;
  height: number;
  avifSrcSet: string;
  webpSrcSet: string;
  /** The widest the photograph may be shown, in CSS pixels. */
  maxWidth: number;
  dominantColor: string;
}

/** The position `step` places away from `index` in a ring of `count` slides. */
export function wrapIndex(index: number, step: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + step) % count) + count) % count;
}

/** "Photograph 3 of 17": the position as it is shown and announced. */
export function positionLabel(index: number, count: number): string {
  return `Photograph ${index + 1} of ${count}`;
}
