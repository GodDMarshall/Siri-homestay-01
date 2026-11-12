// Rectangle maths shared by the depth stage (which part of a photograph is on screen) and the
// doorway transition (where a photograph must sit so that a door fills the screen). Pure functions;
// rectangles are in CSS pixels unless a name says "uv" (fractions of a photograph, origin top-left).

import type { Region } from '@/content/media.types';
import { clamp, lerp } from './easing';

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CENTRE: Readonly<Point> = { x: 0.5, y: 0.5 };

export function rectFrom(rect: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>): Rect {
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

export function rectCentre(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export function lerpRect(from: Rect, to: Rect, t: number): Rect {
  return {
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    width: lerp(from.width, to.width, t),
    height: lerp(from.height, to.height, t),
  };
}

/** The overlap of two rectangles; an empty overlap collapses to zero size at the nearest edge. */
export function intersectRect(a: Rect, b: Rect): Rect {
  const left = clamp(a.x, b.x, b.x + b.width);
  const top = clamp(a.y, b.y, b.y + b.height);
  const right = clamp(a.x + a.width, b.x, b.x + b.width);
  const bottom = clamp(a.y + a.height, b.y, b.y + b.height);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * Where a whole photograph lands when it is drawn into `box` with `object-fit: cover` and
 * `object-position: focus` (fractions): it fills the box and overflows on one axis.
 *
 * @param aspect width / height of the photograph
 */
export function coverRect(box: Rect, aspect: number, focus: Readonly<Point> = CENTRE): Rect {
  const boxAspect = box.width / box.height;
  const width = aspect > boxAspect ? box.height * aspect : box.width;
  const height = aspect > boxAspect ? box.height : box.width / aspect;
  return {
    x: box.x + (box.width - width) * focus.x,
    y: box.y + (box.height - height) * focus.y,
    width,
    height,
  };
}

/** The on-screen rectangle of a named region of a photograph drawn at `bitmap`. */
export function regionRect(bitmap: Rect, region: Region): Rect {
  return {
    x: bitmap.x + region.x * bitmap.width,
    y: bitmap.y + region.y * bitmap.height,
    width: region.w * bitmap.width,
    height: region.h * bitmap.height,
  };
}

export type FillMode = 'cover' | 'contain';

/**
 * Where a whole photograph must be drawn so that one of its regions fills the viewport, centred.
 * `cover`: the region covers every pixel of the viewport (it overflows on one axis unless the
 * shapes match). `contain`: the whole region is visible.
 */
export function regionFillRect(
  viewport: Rect,
  aspect: number,
  region: Region,
  mode: FillMode = 'cover',
): Rect {
  const regionAspect = (region.w * aspect) / region.h;
  const viewAspect = viewport.width / viewport.height;
  const matchWidths = mode === 'cover' ? regionAspect < viewAspect : regionAspect > viewAspect;
  const regionWidth = matchWidths ? viewport.width : viewport.height * regionAspect;
  const width = regionWidth / region.w;
  const height = width / aspect;
  const centre = rectCentre(viewport);
  return {
    x: centre.x - (region.x + region.w / 2) * width,
    y: centre.y - (region.y + region.h / 2) * height,
    width,
    height,
  };
}

/** A CSS transform with `transform-origin: 0 0`: `translate(x, y) scale(scale)`. */
export interface Placement {
  x: number;
  y: number;
  scale: number;
}

/** The transform that moves an element laid out at `layout` onto `target` (same shape). */
export function placementOf(layout: Rect, target: Rect): Placement {
  return { x: target.x - layout.x, y: target.y - layout.y, scale: target.width / layout.width };
}

/** Where a point of the laid-out element ends up under a placement. */
export function applyPlacement(layout: Rect, placement: Placement, point: Point): Point {
  return {
    x: layout.x + placement.x + (point.x - layout.x) * placement.scale,
    y: layout.y + placement.y + (point.y - layout.y) * placement.scale,
  };
}

export interface DoorCamera {
  /** The photograph as the page shows it: cover-fitted to the viewport around its focus point. */
  from: Rect;
  /** The photograph once the region fills the viewport. */
  to: Rect;
  /** The transform of the cover-fitted photograph (origin top-left) that takes `from` to `to`. */
  placement: Placement;
  /** How much larger the photograph is at the end. */
  zoom: number;
}

/**
 * The camera move of the doorway transition: starting from a photograph shown full-screen with
 * `object-fit: cover` around its focus point, the transform that makes `region` (the door opening)
 * fill the viewport.
 */
export function doorCamera(
  viewport: Rect,
  aspect: number,
  focus: Readonly<Point>,
  region: Region,
  mode: FillMode = 'cover',
): DoorCamera {
  const from = coverRect(viewport, aspect, focus);
  const to = regionFillRect(viewport, aspect, region, mode);
  return { from, to, placement: placementOf(from, to), zoom: to.width / from.width };
}

/**
 * A point between two placements of the same photograph, moved as a camera would move it: the
 * size changes exponentially (so the approach has a constant apparent speed) around the single
 * point of the screen that both placements share.
 */
export function zoomRect(from: Rect, to: Rect, t: number): Rect {
  const ratio = to.width / from.width;
  if (Math.abs(ratio - 1) < 1e-6) {
    return {
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
      width: from.width,
      height: from.height,
    };
  }
  const scale = ratio ** t;
  const pivotX = (to.x - ratio * from.x) / (1 - ratio);
  const pivotY = (to.y - ratio * from.y) / (1 - ratio);
  return {
    x: pivotX + (from.x - pivotX) * scale,
    y: pivotY + (from.y - pivotY) * scale,
    width: from.width * scale,
    height: from.height * scale,
  };
}

/**
 * Turns a computed `object-position` ("19% 48%", "0px 12px") into fractions. Pixel values are
 * measured against the spare space on each axis (`slack` = box size minus drawn size).
 */
export function parseObjectPosition(value: string, slackX: number, slackY: number): Point {
  const parts = value.trim().split(/\s+/);
  const read = (part: string | undefined, slack: number): number => {
    if (!part) return 0.5;
    const number = Number.parseFloat(part);
    if (!Number.isFinite(number)) return 0.5;
    if (part.endsWith('%')) return number / 100;
    return Math.abs(slack) < 0.5 ? 0.5 : number / slack;
  };
  return { x: read(parts[0], slackX), y: read(parts[1] ?? parts[0], slackY) };
}

// ---------------------------------------------------------------------------------------------
// Framing for the depth stage, in uv.

/** The part of a photograph that is on screen: top-left corner and size, as fractions of it. */
export interface UvWindow {
  u: number;
  v: number;
  width: number;
  height: number;
}

export interface StageFraming {
  /** What the stage shows at rest. */
  window: UvWindow;
  /** How much the photograph is enlarged beyond a plain cover fit to leave room for parallax. */
  overscan: number;
  /**
   * The `transform-origin` (fractions of the stage) for which a CSS `scale(overscan)` of the
   * cover-fitted photograph shows exactly `window`. The still photograph under the canvas uses it,
   * so the canvas can fade in over it without a jump.
   */
  origin: Point;
}

/**
 * The resting frame of a photograph in a stage: an `object-fit: cover` fit around the focus point,
 * enlarged just enough that a parallax shift of up to `margin` (uv) on either side never samples
 * outside the photograph. `minOverscan` asks for at least that much enlargement (the stage passes
 * the fixed value it also wrote into the HTML, see `stageOverscan`).
 */
export function restFraming(
  viewAspect: number,
  imageAspect: number,
  focus: Readonly<Point>,
  margin: Readonly<Point>,
  minOverscan = 1,
): StageFraming {
  const baseWidth = Math.min(1, viewAspect / imageAspect);
  const baseHeight = Math.min(1, imageAspect / viewAspect);
  const overscan = Math.max(
    1,
    minOverscan,
    baseWidth / (1 - 2 * margin.x),
    baseHeight / (1 - 2 * margin.y),
  );
  const width = baseWidth / overscan;
  const height = baseHeight / overscan;
  const coverU = (1 - baseWidth) * focus.x;
  const coverV = (1 - baseHeight) * focus.y;
  const u = clamp(coverU + (baseWidth - width) / 2, margin.x, 1 - margin.x - width);
  const v = clamp(coverV + (baseHeight - height) / 2, margin.y, 1 - margin.y - height);
  return {
    window: { u, v, width, height },
    overscan,
    origin: {
      x: baseWidth - width > 1e-9 ? (u - coverU) / (baseWidth - width) : 0.5,
      y: baseHeight - height > 1e-9 ? (v - coverV) / (baseHeight - height) : 0.5,
    },
  };
}

/**
 * The frame for a camera pose: the resting frame magnified by `zoom` around `anchor` (a uv point,
 * usually the focus or vanishing point) and slid by `pan` (-1..1 of the spare photograph on each
 * side). The result always stays `margin` inside the photograph.
 */
export function cameraWindow(
  rest: UvWindow,
  zoom: number,
  pan: Readonly<Point>,
  anchor: Readonly<Point>,
  margin: Readonly<Point>,
): UvWindow {
  const z = Math.max(1, zoom);
  const width = rest.width / z;
  const height = rest.height / z;
  const slide = (
    restStart: number,
    restSize: number,
    size: number,
    anchorAt: number,
    edge: number,
    amount: number,
  ): number => {
    const min = edge;
    const max = 1 - edge - size;
    const relative = clamp((anchorAt - restStart) / restSize, 0, 1);
    const start = clamp(anchorAt - relative * size, min, max);
    const shift = clamp(amount, -1, 1);
    return shift >= 0 ? start + (max - start) * shift : start + (start - min) * shift;
  };
  return {
    u: slide(rest.u, rest.width, width, anchor.x, margin.x, pan.x),
    v: slide(rest.v, rest.height, height, anchor.y, margin.y, pan.y),
    width,
    height,
  };
}

/** A CSS transform as `translate(x%, y%) scale(scale)`, percentages of the element's own box. */
export interface PercentTransform {
  xPercent: number;
  yPercent: number;
  scale: number;
}

/**
 * The CSS transform that makes a cover-fitted photograph show `window`, for an element whose
 * `transform-origin` is the framing's origin. At rest it is exactly `scale(overscan)`. The still
 * photographs use it when there is no canvas, and the hotspot layer uses it to stay on the picture.
 */
export function windowTransform(framing: StageFraming, window: UvWindow): PercentTransform {
  const rest = framing.window;
  // What the element shows with no transform at all: the plain cover fit.
  const coverWidth = rest.width * framing.overscan;
  const coverHeight = rest.height * framing.overscan;
  const coverU = rest.u - framing.origin.x * (coverWidth - rest.width);
  const coverV = rest.v - framing.origin.y * (coverHeight - rest.height);
  const scale = coverWidth / window.width;
  return {
    scale,
    xPercent: ((coverU - window.u) / window.width - framing.origin.x * (1 - scale)) * 100,
    yPercent: ((coverV - window.v) / window.height - framing.origin.y * (1 - scale)) * 100,
  };
}

export function percentTransformCss(transform: PercentTransform): string {
  return `translate3d(${transform.xPercent.toFixed(3)}%, ${transform.yPercent.toFixed(3)}%, 0) scale(${transform.scale.toFixed(5)})`;
}
