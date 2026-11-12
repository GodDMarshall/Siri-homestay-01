// Depth maps are estimates, and their edges rarely sit exactly on the edges of the photograph.
// Displacing a photograph by a crisp but slightly misplaced edge tears thin things apart (bamboo
// leaves, pergola slats). So before a depth map becomes a texture it is made small, spread
// ("dilated") so that near things carry a rim of their background with them, and blurred so that
// every edge is a gentle ramp. What is left to stretch is then a few pixels of background beside
// the object, where it is hard to see, and the outline of the object itself stays whole.

import type { DecodedImage } from './texture-loader';

export interface DepthPixels {
  /** One byte per pixel, row by row, 255 = near. */
  data: Uint8Array;
  width: number;
  height: number;
}

type Pick = (a: number, b: number) => number;

/** Replaces each value by the largest (or, for the blur, the mean) within `radius` along one axis. */
function pass(
  source: Uint8Array,
  target: Uint8Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
  mode: 'max' | 'mean',
): void {
  const lineCount = horizontal ? height : width;
  const lineLength = horizontal ? width : height;
  const step = horizontal ? 1 : width;
  const larger: Pick = (a, b) => (a > b ? a : b);
  for (let line = 0; line < lineCount; line += 1) {
    const start = horizontal ? line * width : line;
    for (let position = 0; position < lineLength; position += 1) {
      const from = Math.max(0, position - radius);
      const to = Math.min(lineLength - 1, position + radius);
      let result = 0;
      for (let other = from; other <= to; other += 1) {
        const value = source[start + other * step] ?? 0;
        result = mode === 'max' ? larger(result, value) : result + value;
      }
      target[start + position * step] =
        mode === 'max' ? result : Math.round(result / (to - from + 1));
    }
  }
}

/**
 * Spreads near values outwards by `dilate` pixels, then blurs with a box of `blur` pixels applied
 * twice (close to a Gaussian). Returns new pixels; the input is not changed.
 */
export function softenDepth(pixels: DepthPixels, dilate: number, blur: number): DepthPixels {
  const { width, height } = pixels;
  let current = Uint8Array.from(pixels.data);
  let scratch = new Uint8Array(current.length);
  const run = (radius: number, horizontal: boolean, mode: 'max' | 'mean') => {
    pass(current, scratch, width, height, radius, horizontal, mode);
    [current, scratch] = [scratch, current];
  };
  if (dilate > 0) {
    run(dilate, true, 'max');
    run(dilate, false, 'max');
  }
  if (blur > 0) {
    for (let repeat = 0; repeat < 2; repeat += 1) {
      run(blur, true, 'mean');
      run(blur, false, 'mean');
    }
  }
  return { data: current, width, height };
}

/**
 * Draws a decoded depth map at `width` pixels wide and reads it back as one byte per pixel.
 * Null where a 2D canvas cannot be read (the caller then uses the depth map as it is).
 */
export function readDepthPixels(image: DecodedImage, width: number): DepthPixels | null {
  const sourceWidth = 'naturalWidth' in image ? image.naturalWidth : image.width;
  const sourceHeight = 'naturalHeight' in image ? image.naturalHeight : image.height;
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) return null;
  const targetWidth = Math.max(8, Math.min(Math.round(width), sourceWidth));
  const targetHeight = Math.max(8, Math.round((targetWidth * sourceHeight) / sourceWidth));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  try {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, targetWidth, targetHeight);
    const rgba = context.getImageData(0, 0, targetWidth, targetHeight).data;
    const data = new Uint8Array(targetWidth * targetHeight);
    for (let index = 0; index < data.length; index += 1) data[index] = rgba[index * 4] ?? 0;
    return { data, width: targetWidth, height: targetHeight };
  } catch {
    return null;
  } finally {
    // Frees the backing store at once instead of waiting for garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
}
