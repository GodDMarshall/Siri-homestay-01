// The doorway transition as numbers. Given where the visitor clicked, the doorway photograph and
// the room photograph, `planDoorway` works out, sample by sample, where every layer of the overlay
// sits: the exterior photograph growing from the card and pushing in on the door, the opening that
// clips the room photograph, the room photograph coming up to its place on the room page, and the
// veils that stand in for the eye adapting to the light. The component only turns the samples into
// Web Animations keyframes, which the browser's compositor then plays without any script.
//
// Everything here is pure and unit-tested.

import type { Region } from '@/content/media.types';
import { clamp, clamp01, lerp, smoothstep } from './easing';
import {
  coverRect,
  intersectRect,
  rectCentre,
  regionFillRect,
  regionRect,
  zoomRect,
  type Placement,
  type Point,
  type Rect,
  type Size,
} from './geometry';

export type DoorTier = 'full' | 'lite';

/** Whether the visitor walks in from daylight (the room adapts brighter) or from the night. */
export type DoorLight = 'day' | 'night';

export interface DoorPlanInput {
  /** Size of the overlay, which covers the viewport. */
  viewport: Size;
  tier: DoorTier;
  /**
   * Where the journey starts: the box of the image on the clicked card, and where the whole
   * doorway photograph sits behind that box (it is cropped by the card). `bitmap` is null when the
   * card shows some other picture; the doorway photograph then fades in over the box.
   */
  origin: { box: Rect; bitmap: Rect | null };
  door: { aspect: number; focus: Point; region: Region };
  room: { aspect: number; focus: Point };
  light: DoorLight;
}

/** One instant of the transition. Rectangles are in viewport pixels. */
export interface DoorSample {
  /** Position in time, 0 to 1 of `durationMs`. */
  offset: number;
  /** The whole exterior photograph. */
  door: Rect;
  /** The part of the screen in which the exterior photograph shows. */
  doorClip: Rect;
  /** The door opening, clipped to what is on screen: the room shows only inside it. */
  portalClip: Rect;
  /** The whole room photograph. */
  room: Rect;
  backdrop: number;
  doorOpacity: number;
  /** Opacity of the opening as a whole: it first goes dark (or bright, at night). */
  portal: number;
  /** Opacity of the room photograph inside the opening. */
  roomOpacity: number;
  exteriorVeil: number;
  roomVeil: number;
}

export interface DoorPlan {
  /** Length of the camera move. */
  durationMs: number;
  /** From this moment the old page is fully hidden and the route may change underneath. */
  coverAtMs: number;
  /** Length of the move onto the room page's hero, when it is not where the plan assumed. */
  settleMs: number;
  /** Length of the final dissolve into the room page. */
  dissolveMs: number;
  samples: DoorSample[];
  /** The boxes the two photographs are laid out in; their transforms are relative to these. */
  layout: { door: Rect; room: Rect };
  /** How many times larger the exterior photograph is at the end than when it filled the screen. */
  zoom: number;
}

/**
 * How far behind the door the room is taken to be, as a share of the distance from which the
 * approach starts. It sets how much slower the room grows than the door frame, which is the
 * parallax that makes the opening read as a doorway rather than as a picture getting bigger.
 */
export const ROOM_DEPTH = 0.8;

interface Timing {
  /** The lift from the card to full-screen: time per unit of log-scale, and its bounds. */
  liftPerLogMs: number;
  liftMinMs: number;
  liftMaxMs: number;
  /** The walk to the door: a base time plus time per unit of log-scale, and its bounds. */
  pushBaseMs: number;
  pushPerLogMs: number;
  pushMinMs: number;
  pushMaxMs: number;
  /** The old page is hidden after this long. */
  coverMs: number;
  /** Spacing of the keyframes. */
  stepMs: number;
  settleMs: number;
  dissolveMs: number;
}

const TIMING: Record<DoorTier, Timing> = {
  // Camera move 1.2 to 1.8 s, plus the dissolve: about 1.5 to 2.1 s (2.3 s with a settle).
  full: {
    liftPerLogMs: 450,
    liftMinMs: 240,
    liftMaxMs: 460,
    pushBaseMs: 650,
    pushPerLogMs: 250,
    pushMinMs: 950,
    pushMaxMs: 1350,
    coverMs: 220,
    stepMs: 1000 / 60,
    settleMs: 260,
    dissolveMs: 260,
  },
  // About 0.9 s in all.
  lite: {
    liftPerLogMs: 240,
    liftMinMs: 140,
    liftMaxMs: 220,
    pushBaseMs: 420,
    pushPerLogMs: 30,
    pushMinMs: 420,
    pushMaxMs: 500,
    coverMs: 150,
    stepMs: 1000 / 30,
    settleMs: 160,
    dissolveMs: 240,
  },
};

/**
 * Speed (as a slope of its easing) at which the lift hands over to the walk. Above 1 the lift is
 * still gathering pace when the photograph fills the screen, so the two read as one movement.
 */
const LIFT_EXIT_SLOPE = 1.2;

/** A cubic from 0 to 1 with the given slopes at its ends; it never turns back for slopes up to 3. */
function hermite(x: number, startSlope: number, endSlope: number): number {
  const t = clamp01(x);
  const t2 = t * t;
  const t3 = t2 * t;
  return (t3 - 2 * t2 + t) * startSlope + (3 * t2 - 2 * t3) + (t3 - t2) * endSlope;
}

/** A maximum without a corner: never below either value, and exact when `softness` is 0. */
function softMax(a: number, b: number, softness: number): number {
  return 0.5 * (a + b + Math.sqrt((a - b) ** 2 + softness ** 2));
}

/** The longest any transition can last before it is cut short (docs/MOTION.md). */
export const DOORWAY_WATCHDOG_MS = 2500;

function fractionsWithin(outer: Rect, inner: Rect): Rect {
  return {
    x: (inner.x - outer.x) / outer.width,
    y: (inner.y - outer.y) / outer.height,
    width: inner.width / outer.width,
    height: inner.height / outer.height,
  };
}

function rectAtFractions(outer: Rect, fractions: Rect): Rect {
  return {
    x: outer.x + fractions.x * outer.width,
    y: outer.y + fractions.y * outer.height,
    width: fractions.width * outer.width,
    height: fractions.height * outer.height,
  };
}

function lerpFractions(from: Rect, to: Rect, t: number): Rect {
  return {
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    width: lerp(from.width, to.width, t),
    height: lerp(from.height, to.height, t),
  };
}

/** Slides `rect` the least distance that makes it cover `target` on each axis where it can. */
function coverBySliding(rect: Rect, target: Rect): Rect {
  const slide = (start: number, size: number, targetStart: number, targetSize: number) => {
    if (size < targetSize) return targetStart + (targetSize - size) / 2;
    return clamp(start, targetStart + targetSize - size, targetStart);
  };
  return {
    x: slide(rect.x, rect.width, target.x, target.width),
    y: slide(rect.y, rect.height, target.y, target.height),
    width: rect.width,
    height: rect.height,
  };
}

export function planDoorway(input: DoorPlanInput): DoorPlan {
  const timing = TIMING[input.tier];
  const viewport: Rect = { x: 0, y: 0, ...input.viewport };
  const centre = rectCentre(viewport);

  // The exterior photograph: on the card, filling the screen, and with the door filling the screen.
  const onScreen = coverRect(viewport, input.door.aspect, input.door.focus);
  const atDoor = regionFillRect(viewport, input.door.aspect, input.door.region, 'cover');
  const onCard =
    input.origin.bitmap ?? coverRect(input.origin.box, input.door.aspect, input.door.focus);
  const fadeIn = input.origin.bitmap === null;

  // The room photograph where the room page is expected to show it: full-screen, cover-fitted.
  const roomRest = coverRect(viewport, input.room.aspect, input.room.focus);
  const bed: Point = {
    x: roomRest.x + input.room.focus.x * roomRest.width,
    y: roomRest.y + input.room.focus.y * roomRest.height,
  };

  // Distances along the move, in log-scale: equal steps look like equal steps of a walk.
  const liftDistance = Math.abs(Math.log(onScreen.width / onCard.width));
  const pushDistance = Math.max(0, Math.log(atDoor.width / onScreen.width));
  const zoom = atDoor.width / onScreen.width;

  // Two stretches of time that join without a change of speed: a short lift from the card that is
  // still gathering pace when the photograph fills the screen, then the walk to the door, which
  // starts at that pace and comes to rest in the room.
  const lifts = liftDistance > 0.02;
  const liftMs = lifts
    ? clamp(liftDistance * timing.liftPerLogMs, timing.liftMinMs, timing.liftMaxMs)
    : 0;
  const pushMs = clamp(
    timing.pushBaseMs + timing.pushPerLogMs * pushDistance,
    timing.pushMinMs,
    timing.pushMaxMs,
  );
  const durationMs = liftMs + pushMs;
  const handoverSpeed = lifts ? (LIFT_EXIT_SLOPE * liftDistance) / liftMs : 0;
  const pushStartSlope =
    pushDistance > 0 ? clamp((handoverSpeed * pushMs) / pushDistance, 0, 2.5) : 0;
  const count = Math.max(2, Math.round(durationMs / timing.stepMs));

  const cropOnCard = fractionsWithin(onCard, input.origin.box);
  const cropOnScreen = fractionsWithin(onScreen, viewport);
  const roomStartScale = (1 / zoom + ROOM_DEPTH) / (1 + ROOM_DEPTH);
  const bright = input.light === 'day';

  const samples: DoorSample[] = [];
  for (let index = 0; index <= count; index += 1) {
    const offset = index / count;
    const timeMs = offset * durationMs;

    let door: Rect;
    let doorClip: Rect;
    let approach: number;
    if (timeMs < liftMs) {
      const lift = hermite(timeMs / liftMs, 0, LIFT_EXIT_SLOPE);
      door = zoomRect(onCard, onScreen, lift);
      // The crop is interpolated as a share of the photograph, so the clip can never run past it.
      doorClip = intersectRect(
        rectAtFractions(door, lerpFractions(cropOnCard, cropOnScreen, lift)),
        viewport,
      );
      approach = 0;
    } else {
      approach = hermite((timeMs - liftMs) / pushMs, pushStartSlope, 0);
      door = zoomRect(onScreen, atDoor, approach);
      doorClip = viewport;
    }

    const opening = regionRect(door, input.door.region);
    const portalClip = intersectRect(opening, doorClip);

    // The room is further away than the door frame, so it grows more slowly (see ROOM_DEPTH). It
    // must also always fill the opening, because the photograph holds nothing beyond its own
    // edges; the soft maximum joins the two demands without a visible change of pace.
    const doorScale = Math.max(door.width / onScreen.width, 1);
    const distantScale = (1 / zoom + ROOM_DEPTH) / (1 / doorScale + ROOM_DEPTH);
    const fillScale = Math.max(
      portalClip.width / roomRest.width,
      portalClip.height / roomRest.height,
    );
    const roomScale =
      approach > 0 ? softMax(distantScale, fillScale, 0.03 * (1 - approach)) : roomStartScale;
    // The bed starts in the middle of the opening and drifts to its place on the room page.
    const drift = smoothstep(0.1, 1, approach);
    const openingCentre = rectCentre(opening);
    const roomWidth = roomRest.width * roomScale;
    const roomHeight = roomRest.height * roomScale;
    const room = coverBySliding(
      {
        x: openingCentre.x + (bed.x - centre.x) * drift - input.room.focus.x * roomWidth,
        y: openingCentre.y + (bed.y - centre.y) * drift - input.room.focus.y * roomHeight,
        width: roomWidth,
        height: roomHeight,
      },
      portalClip,
    );

    samples.push({
      offset,
      door,
      doorClip,
      portalClip,
      room,
      backdrop: smoothstep(0, timing.coverMs, timeMs),
      doorOpacity: fadeIn ? smoothstep(0, timing.coverMs * 0.8, timeMs) : 1,
      // Seen from outside in daylight a doorway is a dark hole (at night, a glare): the opening
      // first closes to that, which hides the interior the exterior photograph happens to show,
      // and the bed photograph then comes up out of it as the eye adapts.
      portal: smoothstep(0.02, 0.16, approach),
      roomOpacity: smoothstep(0.1, 0.4, approach),
      roomVeil: (bright ? 0.5 : 0.36) * (1 - smoothstep(0.3, 0.92, approach)),
      // Meanwhile the outside burns out to white, or by night falls away to black.
      exteriorVeil: (bright ? 0.55 : 0.6) * smoothstep(0.3, 1, approach),
    });
  }

  // The last sample is exact by construction, not by the luck of the easing landing on 1.
  const last = samples[samples.length - 1];
  if (last) {
    last.door = atDoor;
    last.doorClip = viewport;
    last.portalClip = viewport;
    last.room = roomRest;
  }

  return {
    durationMs,
    coverAtMs: timing.coverMs,
    settleMs: timing.settleMs,
    dissolveMs: timing.dissolveMs,
    samples,
    layout: { door: onScreen, room: roomRest },
    zoom,
  };
}

// ---------------------------------------------------------------------------------------------
// From rectangles to transforms.
//
// A rectangular clip that moves on the compositor in every browser is made of two nested boxes,
// each the size of the viewport with `overflow: hidden`, each moved only by a translation: the
// outer one cuts the right and bottom edges, the inner one the left and top edges. Because every
// value below is a sum of the sampled coordinates, linear interpolation between two samples keeps
// the clip, the door frame and the room exactly registered.

export interface ClipBoxes {
  /** Translation of the outer box. */
  outer: Point;
  /** Translation of the inner box, relative to the outer one. */
  inner: Point;
  /** Screen position of the inner box's top-left corner: the origin for anything inside it. */
  origin: Point;
}

/** `clip` must lie inside the viewport. */
export function clipBoxes(clip: Rect, viewport: Size): ClipBoxes {
  const outer = {
    x: clip.x + clip.width - viewport.width,
    y: clip.y + clip.height - viewport.height,
  };
  return {
    outer,
    inner: { x: clip.x - outer.x, y: clip.y - outer.y },
    origin: { x: clip.x, y: clip.y },
  };
}

/**
 * The transform (origin top-left) of an element laid out at the inner clip box's corner with size
 * `layout`, so that it appears at `bitmap` on screen.
 */
export function layerPlacement(bitmap: Rect, layout: Size, origin: Point): Placement {
  return {
    x: bitmap.x - origin.x,
    y: bitmap.y - origin.y,
    scale: bitmap.width / layout.width,
  };
}

function px(value: number): string {
  return `${Math.round(value * 1000) / 1000}px`;
}

export function translateCss(point: Point): string {
  return `translate3d(${px(point.x)}, ${px(point.y)}, 0px)`;
}

export function placementCss(placement: Placement): string {
  return `${translateCss(placement)} scale(${Math.round(placement.scale * 1e6) / 1e6})`;
}

// Type aliases rather than interfaces: only aliases are assignable to the DOM's `Keyframe`.
export type TransformKeyframe = {
  offset: number;
  transform: string;
};

export type OpacityKeyframe = {
  offset: number;
  opacity: number;
};

/** One list of keyframes per animated element of the overlay. */
export interface DoorKeyframes {
  backdrop: OpacityKeyframe[];
  doorOuter: TransformKeyframe[];
  doorInner: TransformKeyframe[];
  doorImage: TransformKeyframe[];
  doorOpacity: OpacityKeyframe[];
  exteriorVeil: OpacityKeyframe[];
  portalOuter: TransformKeyframe[];
  portalInner: TransformKeyframe[];
  portalOpacity: OpacityKeyframe[];
  roomImage: TransformKeyframe[];
  roomOpacity: OpacityKeyframe[];
  roomVeil: OpacityKeyframe[];
}

export function doorKeyframes(plan: DoorPlan, viewport: Size): DoorKeyframes {
  const frames: DoorKeyframes = {
    backdrop: [],
    doorOuter: [],
    doorInner: [],
    doorImage: [],
    doorOpacity: [],
    exteriorVeil: [],
    portalOuter: [],
    portalInner: [],
    portalOpacity: [],
    roomImage: [],
    roomOpacity: [],
    roomVeil: [],
  };
  for (const sample of plan.samples) {
    const { offset } = sample;
    const doorClip = clipBoxes(sample.doorClip, viewport);
    const portalClip = clipBoxes(sample.portalClip, viewport);
    frames.backdrop.push({ offset, opacity: sample.backdrop });
    frames.doorOuter.push({ offset, transform: translateCss(doorClip.outer) });
    frames.doorInner.push({ offset, transform: translateCss(doorClip.inner) });
    frames.doorImage.push({
      offset,
      transform: placementCss(layerPlacement(sample.door, plan.layout.door, doorClip.origin)),
    });
    frames.doorOpacity.push({ offset, opacity: sample.doorOpacity });
    frames.exteriorVeil.push({ offset, opacity: sample.exteriorVeil });
    frames.portalOuter.push({ offset, transform: translateCss(portalClip.outer) });
    frames.portalInner.push({ offset, transform: translateCss(portalClip.inner) });
    frames.portalOpacity.push({ offset, opacity: sample.portal });
    frames.roomImage.push({
      offset,
      transform: placementCss(layerPlacement(sample.room, plan.layout.room, portalClip.origin)),
    });
    frames.roomOpacity.push({ offset, opacity: sample.roomOpacity });
    frames.roomVeil.push({ offset, opacity: sample.roomVeil });
  }
  return frames;
}

export interface SettleKeyframes {
  portalOuter: [TransformKeyframe, TransformKeyframe];
  portalInner: [TransformKeyframe, TransformKeyframe];
  roomImage: [TransformKeyframe, TransformKeyframe];
}

/**
 * The short move at the end, from where the plan left the room photograph (full-screen) onto the
 * hero of the room page as it really is: `heroBox` is the hero's box and `heroBitmap` the place of
 * the whole photograph behind it.
 */
export function settleKeyframes(
  plan: DoorPlan,
  viewport: Size,
  heroBox: Rect,
  heroBitmap: Rect,
): SettleKeyframes {
  const screen: Rect = { x: 0, y: 0, ...viewport };
  const fromClip = clipBoxes(screen, viewport);
  const toClip = clipBoxes(intersectRect(heroBox, screen), viewport);
  const layout = plan.layout.room;
  return {
    portalOuter: [
      { offset: 0, transform: translateCss(fromClip.outer) },
      { offset: 1, transform: translateCss(toClip.outer) },
    ],
    portalInner: [
      { offset: 0, transform: translateCss(fromClip.inner) },
      { offset: 1, transform: translateCss(toClip.inner) },
    ],
    roomImage: [
      { offset: 0, transform: placementCss(layerPlacement(layout, layout, fromClip.origin)) },
      { offset: 1, transform: placementCss(layerPlacement(heroBitmap, layout, toClip.origin)) },
    ],
  };
}

/** True when two rectangles differ by more than `tolerance` pixels anywhere. */
export function rectsDiffer(a: Rect, b: Rect, tolerance = 1.5): boolean {
  return (
    Math.abs(a.x - b.x) > tolerance ||
    Math.abs(a.y - b.y) > tolerance ||
    Math.abs(a.x + a.width - (b.x + b.width)) > tolerance ||
    Math.abs(a.y + a.height - (b.y + b.height)) > tolerance
  );
}
