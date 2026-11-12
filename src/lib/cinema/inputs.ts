// Where the visitor is "looking": the mouse pointer on a desktop, or the tilt of a phone once the
// visitor has allowed it. Both are normalised to -1..1 on each axis and smoothed, and both feed the
// same shared value, which depth stages turn into a small camera offset.

import { clamp } from './easing';
import { frameLoop } from './frame';
import { smoothingFactor } from './scroll';

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * A pointer position as -1..1 on each axis: (0, 0) is the middle of the area, (-1, -1) its top-left
 * corner. Positions outside the area are clamped to the edge.
 */
export function normalisePointer(x: number, y: number, width: number, height: number): Vec2 {
  if (!(width > 0) || !(height > 0)) return { x: 0, y: 0 };
  return {
    x: clamp((x / width) * 2 - 1, -1, 1),
    y: clamp((y / height) * 2 - 1, -1, 1),
  };
}

/** Device orientation in degrees: `beta` front-to-back (-180..180), `gamma` left-to-right (-90..90). */
export interface TiltReading {
  beta: number;
  gamma: number;
}

/** Tilting this many degrees away from the resting pose reaches the full offset. */
export const TILT_RANGE_DEG = 14;

function wrapDegrees(value: number): number {
  return ((((value + 180) % 360) + 360) % 360) - 180;
}

/**
 * Device tilt relative to the pose the phone was held in when tilt was switched on, as -1..1 on
 * each axis of the screen as the visitor sees it (`screenAngle` is screen.orientation.angle: the
 * axes swap when the phone is turned on its side).
 */
export function normaliseTilt(
  reading: TiltReading,
  baseline: TiltReading,
  screenAngle = 0,
  rangeDeg = TILT_RANGE_DEG,
): Vec2 {
  const dBeta = wrapDegrees(reading.beta - baseline.beta);
  const dGamma = wrapDegrees(reading.gamma - baseline.gamma);
  const angle = ((Math.round(screenAngle / 90) % 4) + 4) % 4;
  let x: number;
  let y: number;
  if (angle === 1) {
    x = dBeta;
    y = -dGamma;
  } else if (angle === 2) {
    x = -dGamma;
    y = -dBeta;
  } else if (angle === 3) {
    x = -dBeta;
    y = dGamma;
  } else {
    x = dGamma;
    y = dBeta;
  }
  return { x: clamp(x / rangeDeg, -1, 1), y: clamp(y / rangeDeg, -1, 1) };
}

/**
 * One smoothing step of `current` towards `target` (frame-rate independent, see `damp`). Mutates
 * `current`; returns true while it is still moving.
 */
export function dampVec(
  current: Vec2,
  target: Readonly<Vec2>,
  dtMs: number,
  tauMs: number,
  epsilon = 0.0008,
): boolean {
  const k = smoothingFactor(dtMs, tauMs);
  current.x += (target.x - current.x) * k;
  current.y += (target.y - current.y) * k;
  if (Math.abs(target.x - current.x) <= epsilon && Math.abs(target.y - current.y) <= epsilon) {
    current.x = target.x;
    current.y = target.y;
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// The shared look value (browser only).

export type LookListener = (look: Readonly<Vec2>) => void;

export type TiltStatus = 'unsupported' | 'available' | 'granted' | 'denied';

const POINTER_TAU_MS = 140;
const TILT_TAU_MS = 180;

const look: Vec2 = { x: 0, y: 0 };
const target: Vec2 = { x: 0, y: 0 };
const lookListeners = new Set<LookListener>();
const tiltListeners = new Set<() => void>();
let stopFrame: (() => void) | null = null;
let pointerAttached = false;
let tiltStatus: TiltStatus | null = null;
let tiltBaseline: TiltReading | null = null;
let tiltActive = false;

function tick(_time: number, dtMs: number): void {
  const moving = dampVec(look, target, dtMs, tiltActive ? TILT_TAU_MS : POINTER_TAU_MS);
  for (const listener of Array.from(lookListeners)) listener(look);
  if (!moving) {
    stopFrame?.();
    stopFrame = null;
  }
}

function wake(): void {
  if (stopFrame || lookListeners.size === 0) return;
  stopFrame = frameLoop().subscribe(tick, 'measure');
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch' || tiltActive) return;
  const next = normalisePointer(
    event.clientX,
    event.clientY,
    window.innerWidth,
    window.innerHeight,
  );
  target.x = next.x;
  target.y = next.y;
  wake();
}

function onPointerGone(): void {
  if (tiltActive) return;
  target.x = 0;
  target.y = 0;
  wake();
}

function onOrientation(event: DeviceOrientationEvent): void {
  if (event.beta === null || event.gamma === null) return;
  const reading = { beta: event.beta, gamma: event.gamma };
  tiltBaseline ??= reading;
  const next = normaliseTilt(reading, tiltBaseline, window.screen.orientation?.angle ?? 0);
  target.x = next.x;
  target.y = next.y;
  wake();
}

function attachPointer(): void {
  if (pointerAttached) return;
  pointerAttached = true;
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerGone);
  window.addEventListener('blur', onPointerGone);
}

function detachPointer(): void {
  if (!pointerAttached) return;
  pointerAttached = false;
  window.removeEventListener('pointermove', onPointerMove);
  document.documentElement.removeEventListener('pointerleave', onPointerGone);
  window.removeEventListener('blur', onPointerGone);
}

function syncTiltListener(): void {
  const wanted = tiltStatus === 'granted' && lookListeners.size > 0;
  if (wanted === tiltActive) return;
  tiltActive = wanted;
  if (wanted) {
    tiltBaseline = null;
    window.addEventListener('deviceorientation', onOrientation);
  } else {
    window.removeEventListener('deviceorientation', onOrientation);
  }
}

/**
 * Follows the smoothed look value. The listener runs once per animation frame while the value is
 * moving, in the `measure` pass. Returns the unsubscribe function.
 */
export function subscribeLook(listener: LookListener): () => void {
  lookListeners.add(listener);
  attachPointer();
  syncTiltListener();
  return () => {
    lookListeners.delete(listener);
    if (lookListeners.size > 0) return;
    detachPointer();
    syncTiltListener();
    stopFrame?.();
    stopFrame = null;
  };
}

/** The current smoothed value (shared object: read it, do not keep or change it). */
export function currentLook(): Readonly<Vec2> {
  return look;
}

interface OrientationPermission {
  requestPermission: () => Promise<string>;
}

/** iOS puts a static `requestPermission` on the event constructor; other platforms have none. */
function needsPermission(value: unknown): value is OrientationPermission {
  return (
    typeof value === 'function' &&
    'requestPermission' in value &&
    typeof value.requestPermission === 'function'
  );
}

function setTiltStatus(next: TiltStatus): void {
  if (tiltStatus === next) return;
  tiltStatus = next;
  syncTiltListener();
  for (const listener of Array.from(tiltListeners)) listener();
}

export function getTiltStatus(): TiltStatus {
  // Tilt is for hand-held devices: a desktop browser has the event but nothing to tilt.
  tiltStatus ??=
    typeof window.DeviceOrientationEvent !== 'undefined' &&
    window.matchMedia('(pointer: coarse)').matches
      ? 'available'
      : 'unsupported';
  return tiltStatus;
}

export function subscribeTilt(listener: () => void): () => void {
  tiltListeners.add(listener);
  return () => {
    tiltListeners.delete(listener);
  };
}

/**
 * Switches tilt on. Must be called from a tap or click: iOS only shows its permission prompt
 * inside a user gesture, and on every platform the site waits for that tap before it listens to
 * the motion sensors at all.
 */
export async function requestTilt(): Promise<TiltStatus> {
  if (getTiltStatus() === 'unsupported') return 'unsupported';
  const orientationEvent: unknown = window.DeviceOrientationEvent;
  if (needsPermission(orientationEvent)) {
    try {
      const answer = await orientationEvent.requestPermission();
      setTiltStatus(answer === 'granted' ? 'granted' : 'denied');
    } catch {
      setTiltStatus('denied');
    }
  } else {
    setTiltStatus('granted');
  }
  return getTiltStatus();
}

/** Switches tilt off again and lets the view settle back to rest. */
export function stopTilt(): void {
  if (tiltStatus !== 'granted') return;
  setTiltStatus('available');
  target.x = 0;
  target.y = 0;
  wake();
}
