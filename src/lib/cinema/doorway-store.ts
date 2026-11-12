// Shared state of the doorway transition. The link that starts it, the overlay that plays it (in
// the root layout) and the marker on the destination page live in three different parts of the
// React tree, and the first of them is unmounted half-way through, so they meet here.

import type { DoorLight, DoorTier } from './door-camera';
import {
  CENTRE,
  coverRect,
  intersectRect,
  parseObjectPosition,
  rectFrom,
  type Point,
  type Rect,
} from './geometry';

export interface DoorwayPhoto {
  /** Largest variant the tier allows; shown as soon as it has decoded. */
  src: string;
  aspect: number;
  focus: Point;
}

export interface DoorwayRequest {
  /** Increases with every transition; the overlay keys its work on it. */
  id: number;
  href: string;
  tier: DoorTier;
  light: DoorLight;
  /** Box of the image the journey starts from, in viewport pixels. */
  originBox: Rect;
  /** Place of the whole doorway photograph behind that box, when the box shows that photograph. */
  originBitmap: Rect | null;
  /** The image file the card is showing, used for the first frames because it is already decoded. */
  originSrc: string | null;
  door: DoorwayPhoto & { region: { x: number; y: number; w: number; h: number } };
  room: DoorwayPhoto;
  /** performance.now() at the click; input events created before it belong to the click itself. */
  startedAt: number;
}

/** Where the destination page shows its hero photograph. */
export interface HeroMeasure {
  box: Rect;
  /** Place of the whole photograph behind the box (it is cropped by `object-fit: cover`). */
  bitmap: Rect | null;
}

export interface DoorwayArrivalReport {
  /** Measures the hero now (the page may have scrolled since it rendered). */
  measure: () => HeroMeasure | null;
  /** Resolves once the page has painted and the hero photograph has decoded. */
  ready: Promise<void>;
}

/** Figures of the most recent transition, shown on the test bench. */
export interface DoorwayStats {
  /** Script time spent planning and starting the animations, in ms. */
  setupMs: number;
  /** Length of the camera move, in ms. */
  durationMs: number;
  /** Magnification of the exterior photograph at the door. */
  zoom: number;
  /** Keyframes per animated layer. */
  samples: number;
}

type Listener = () => void;

let request: DoorwayRequest | null = null;
let arrival: DoorwayArrivalReport | null = null;
let nextId = 1;
const requestListeners = new Set<Listener>();
const arrivalListeners = new Set<Listener>();

function emit(listeners: Set<Listener>): void {
  for (const listener of Array.from(listeners)) listener();
}

export function subscribeDoorway(listener: Listener): () => void {
  requestListeners.add(listener);
  return () => {
    requestListeners.delete(listener);
  };
}

export function getDoorwayRequest(): DoorwayRequest | null {
  return request;
}

export function getServerDoorwayRequest(): DoorwayRequest | null {
  return null;
}

/** Starts a transition. Returns false (and does nothing) while another one is running. */
export function startDoorway(details: Omit<DoorwayRequest, 'id' | 'startedAt'>): boolean {
  if (request) return false;
  arrival = null;
  request = { ...details, id: nextId, startedAt: performance.now() };
  nextId += 1;
  emit(requestListeners);
  return true;
}

/** Ends the transition `id` (a stale id is ignored). */
export function finishDoorway(id: number): void {
  if (!request || request.id !== id) return;
  request = null;
  arrival = null;
  emit(requestListeners);
}

let stats: DoorwayStats | null = null;

export function recordDoorwayStats(next: DoorwayStats): void {
  stats = next;
}

export function getDoorwayStats(): DoorwayStats | null {
  return stats;
}

export function subscribeArrival(listener: Listener): () => void {
  arrivalListeners.add(listener);
  return () => {
    arrivalListeners.delete(listener);
  };
}

export function getArrival(): DoorwayArrivalReport | null {
  return arrival;
}

function painted(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/**
 * Where the whole bitmap of an image sits on screen, from its box and computed style: larger than
 * the box with `object-fit: cover`, the box itself when the image is simply stretched to it.
 * Null when the image has not loaded or uses a fit this does not handle.
 */
export function measureImageBitmap(image: HTMLImageElement): Rect | null {
  if (!(image.naturalWidth > 0) || !(image.naturalHeight > 0)) return null;
  const box = rectFrom(image.getBoundingClientRect());
  if (!(box.width > 0) || !(box.height > 0)) return null;
  const style = window.getComputedStyle(image);
  if (style.objectFit === 'fill') return box;
  if (style.objectFit !== 'cover') return null;
  const aspect = image.naturalWidth / image.naturalHeight;
  const centred = coverRect(box, aspect, CENTRE);
  const position = parseObjectPosition(
    style.objectPosition,
    box.width - centred.width,
    box.height - centred.height,
  );
  return coverRect(box, aspect, position);
}

/**
 * Called by the marker on the destination page once it has rendered. `hero` is the element that
 * holds the hero photograph. Returns the function that withdraws the report (on unmount).
 */
export function announceArrival(hero: Element): () => void {
  const image = hero instanceof HTMLImageElement ? hero : hero.querySelector('img');
  const decoded: Promise<void> = image
    ? image.decode().then(
        () => undefined,
        () => undefined,
      )
    : Promise.resolve();
  const report: DoorwayArrivalReport = {
    measure: () => {
      if (!hero.isConnected) return null;
      const heroBox = rectFrom(hero.getBoundingClientRect());
      // The photograph may be larger than the element that frames it (a depth stage enlarges
      // its photograph slightly and clips it): what the visitor sees is the overlap.
      const box = image ? intersectRect(rectFrom(image.getBoundingClientRect()), heroBox) : heroBox;
      if (!(box.width > 0) || !(box.height > 0)) return null;
      return { box, bitmap: image ? measureImageBitmap(image) : null };
    },
    ready: Promise.all([painted(), decoded]).then(() => undefined),
  };
  arrival = report;
  emit(arrivalListeners);
  return () => {
    if (arrival !== report) return;
    arrival = null;
  };
}
