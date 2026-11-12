// Plays one doorway transition on the overlay's elements. All motion is handed to the browser as
// Web Animations on `transform` and `opacity`, so it runs on the compositor and keeps its pace
// while the main thread is busy rendering the next page. This file only decides when each part
// starts and when the whole thing must stop.

import {
  DOORWAY_WATCHDOG_MS,
  doorKeyframes,
  planDoorway,
  rectsDiffer,
  settleKeyframes,
  type DoorPlan,
} from './door-camera';
import {
  getArrival,
  subscribeArrival,
  type DoorwayArrivalReport,
  type DoorwayRequest,
} from './doorway-store';
import { HOUSE_EASING } from './easing';
import { coverRect, intersectRect, type Rect, type Size } from './geometry';

export interface DoorwayElements {
  /** The overlay itself: fixed, covering the viewport. */
  root: HTMLElement;
  backdrop: HTMLElement;
  /** Two nested clip boxes around the exterior photograph (see door-camera.ts). */
  doorOuter: HTMLElement;
  doorInner: HTMLElement;
  /**
   * The exterior photograph, laid out at the inner box's corner: the file the card was showing
   * and, over it, a sharper copy that is hidden until it has decoded. The transform goes on the
   * <img> elements themselves, so the browser composites the decoded bitmaps directly instead of
   * painting them into tiles, and they stay sharp however far the camera pushes in.
   */
  doorImage: HTMLImageElement;
  doorSharp: HTMLImageElement | null;
  exteriorVeil: HTMLElement;
  /** Two nested clip boxes around the room photograph: the door opening. */
  portalOuter: HTMLElement;
  portalInner: HTMLElement;
  roomImage: HTMLImageElement;
  roomVeil: HTMLElement;
}

export interface DoorwayHooks {
  /** Change the route. Called once, as soon as the old page is hidden (or the run is cut). */
  navigate: () => void;
  /** The destination is about to be revealed: move focus to it. */
  reveal: () => void;
  /** The overlay can be removed. */
  done: () => void;
}

export interface DoorwayRun {
  /** The router reports that the address changed. */
  routeChanged: () => void;
  /** Stop at once and clean up, without calling `done` (the overlay is being unmounted). */
  dispose: () => void;
  /** Setup cost of this run in ms, for the test bench. */
  readonly setupMs: number;
  readonly plan: DoorPlan;
}

type Phase = 'moving' | 'settling' | 'dissolving' | 'ended';

/** How long a destination without an arrival marker is given before the overlay simply fades. */
const NO_MARKER_GRACE_MS = 200;
/** The fade used when the visitor cuts the transition short. */
const CUT_FADE_MS = 140;
/** A press that cut the transition short is waited on for at most this long. */
const POINTER_HOLD_LIMIT_MS = 1500;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

function setSize(element: HTMLElement, rect: Rect): void {
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}

export function playDoorway(
  elements: DoorwayElements,
  request: DoorwayRequest,
  hooks: DoorwayHooks,
): DoorwayRun {
  const setupStart = performance.now();
  const viewport: Size = {
    width: elements.root.clientWidth,
    height: elements.root.clientHeight,
  };
  const screen: Rect = { x: 0, y: 0, ...viewport };
  const plan = planDoorway({
    viewport,
    tier: request.tier,
    origin: { box: request.originBox, bitmap: request.originBitmap },
    door: request.door,
    room: request.room,
    light: request.light,
  });
  const frames = doorKeyframes(plan, viewport);

  setSize(elements.doorImage, plan.layout.door);
  if (elements.doorSharp) setSize(elements.doorSharp, plan.layout.door);
  setSize(elements.roomImage, plan.layout.room);

  const animations: Animation[] = [];
  const timers = new Set<number>();
  let phase: Phase = 'moving';
  let navigated = false;
  let moveDone = false;
  let destinationReady = false;
  let watchedReport: DoorwayArrivalReport | null = null;
  /** A finger or mouse button is down on the overlay: it stays (invisible) until it is lifted. */
  let pointerHeld = false;
  let faded = false;

  const animate = (
    element: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
  ): Animation => {
    const animation = element.animate(keyframes, { fill: 'both', ...options });
    animations.push(animation);
    return animation;
  };
  const later = (callback: () => void, delayMs: number): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      callback();
    }, delayMs);
    timers.add(timer);
  };
  const whenFinished = (animation: Animation, callback: () => void): void => {
    // A cancelled animation rejects; by then the run has ended and nothing is left to do.
    animation.finished.then(callback, () => undefined);
  };

  const move: KeyframeAnimationOptions = { duration: plan.durationMs, easing: 'linear' };
  const lead = animate(elements.backdrop, frames.backdrop, move);
  animate(elements.doorOuter, frames.doorOuter, move);
  animate(elements.doorInner, frames.doorInner, move);
  animate(elements.doorImage, frames.doorImage, move);
  if (elements.doorSharp) animate(elements.doorSharp, frames.doorImage, move);
  animate(elements.exteriorVeil, frames.exteriorVeil, move);
  animate(elements.portalOuter, frames.portalOuter, move);
  animate(elements.portalInner, frames.portalInner, move);
  animate(elements.roomImage, frames.roomImage, move);
  animate(elements.roomVeil, frames.roomVeil, move);
  // Opacity of the two clip groups: the outer boxes carry it together with their translation,
  // so it goes on a separate (additive-free) animation of the same element.
  animate(elements.doorOuter, frames.doorOpacity, move);
  animate(elements.portalOuter, frames.portalOpacity, move);
  animate(elements.roomImage, frames.roomOpacity, move);

  // The card's own image is on screen from the first frame; the sharper file replaces it as soon
  // as it has decoded, without holding anything up.
  const sharp = elements.doorSharp;
  if (sharp) {
    sharp.decode().then(
      () => {
        if (phase !== 'ended') sharp.style.opacity = '1';
      },
      () => undefined,
    );
  }

  const navigate = () => {
    if (navigated) return;
    navigated = true;
    hooks.navigate();
  };

  const cleanUp = () => {
    phase = 'ended';
    for (const timer of timers) window.clearTimeout(timer);
    timers.clear();
    for (const animation of animations) animation.cancel();
    animations.length = 0;
    stopArrival();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerUp, true);
    window.removeEventListener('mousedown', onMouseDown, true);
    window.removeEventListener('popstate', onPopState);
  };

  const end = () => {
    if (phase === 'ended') return;
    // Cancelling the animations below puts every layer back to its unanimated style; the overlay
    // must not show like that in the instant before it is unmounted.
    elements.root.style.visibility = 'hidden';
    cleanUp();
    hooks.done();
  };

  const dissolve = (durationMs: number, easing: string) => {
    phase = 'dissolving';
    hooks.reveal();
    const fade = animate(elements.root, [{ opacity: 1 }, { opacity: 0 }], {
      duration: durationMs,
      easing,
    });
    whenFinished(fade, () => {
      faded = true;
      if (!pointerHeld) end();
    });
  };

  /** The move has finished and the room page is ready: land on its hero, then let go. */
  const arrive = () => {
    if (phase !== 'moving' || !moveDone || !destinationReady) return;
    const hero = getArrival()?.measure() ?? null;
    const heroBox = hero ? intersectRect(hero.box, screen) : null;
    if (!hero || !heroBox || heroBox.width < 1 || heroBox.height < 1) {
      dissolve(plan.dissolveMs, 'ease-out');
      return;
    }
    const heroBitmap = hero.bitmap ?? coverRect(hero.box, request.room.aspect, request.room.focus);
    if (!rectsDiffer(hero.box, screen) && !rectsDiffer(heroBitmap, plan.layout.room)) {
      dissolve(plan.dissolveMs, 'ease-out');
      return;
    }
    phase = 'settling';
    // The exterior is fully hidden behind the room by now; it must not show again when the room
    // draws back to the hero's box.
    elements.doorOuter.style.visibility = 'hidden';
    const settle = settleKeyframes(plan, viewport, hero.box, heroBitmap);
    const timing: KeyframeAnimationOptions = { duration: plan.settleMs, easing: HOUSE_EASING };
    animate(elements.portalOuter, settle.portalOuter, timing);
    animate(elements.portalInner, settle.portalInner, timing);
    const last = animate(elements.roomImage, settle.roomImage, timing);
    whenFinished(last, () => {
      if (phase === 'settling') dissolve(plan.dissolveMs, 'ease-out');
    });
  };

  /** Escape, a second click or tap, the back button or the watchdog: show the page now. */
  const cut = (changeRoute: boolean) => {
    if (phase === 'ended' || phase === 'dissolving') return;
    if (changeRoute) navigate();
    dissolve(CUT_FADE_MS, 'linear');
  };

  const markReady = () => {
    destinationReady = true;
    arrive();
  };

  const watchArrival = () => {
    const report = getArrival();
    if (!report || report === watchedReport || !navigated) return;
    watchedReport = report;
    report.ready.then(
      () => {
        // In development effects run twice: only the report that is still current counts.
        if (phase !== 'ended' && getArrival() === report) markReady();
      },
      () => undefined,
    );
  };
  const stopArrival = subscribeArrival(watchArrival);

  function onKeyDown(event: KeyboardEvent): void {
    if (event.timeStamp <= request.startedAt || event.repeat || MODIFIER_KEYS.has(event.key))
      return;
    cut(true);
  }
  function onPointerDown(event: PointerEvent): void {
    if (event.timeStamp <= request.startedAt) return;
    // The overlay must outlive this press: if it vanished under a finger that is still down, the
    // click that follows would land on whatever the room page has at that spot.
    pointerHeld = true;
    later(releasePointer, POINTER_HOLD_LIMIT_MS);
    cut(true);
  }
  function releasePointer(): void {
    if (!pointerHeld) return;
    pointerHeld = false;
    if (faded) end();
  }
  function onPointerUp(): void {
    // After the click event that follows the release has been dispatched.
    if (pointerHeld) later(releasePointer, 60);
  }
  function onMouseDown(event: MouseEvent): void {
    // Pressing on the overlay would otherwise take focus away from the heading it was moved to.
    if (event.timeStamp > request.startedAt) event.preventDefault();
  }
  function onPopState(): void {
    // The visitor went back: the browser is already restoring the previous page.
    navigated = true;
    cut(false);
  }
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerUp, true);
  window.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('popstate', onPopState);

  later(() => {
    navigate();
    watchArrival();
  }, plan.coverAtMs);
  later(() => cut(true), DOORWAY_WATCHDOG_MS);
  whenFinished(lead, () => {
    moveDone = true;
    arrive();
  });

  const setupMs = performance.now() - setupStart;

  return {
    routeChanged() {
      if (phase === 'ended' || !navigated) return;
      watchArrival();
      // A destination without a marker (an error page, a route that has none) is simply shown.
      later(() => {
        if (!getArrival()) markReady();
      }, NO_MARKER_GRACE_MS);
    },
    dispose() {
      if (phase !== 'ended') cleanUp();
    },
    setupMs,
    plan,
  };
}

/**
 * Moves keyboard and screen-reader focus to the main heading of the page, as arriving on a new
 * page should. The heading is made focusable without joining the tab order.
 */
export function focusMainHeading(): void {
  const heading = document.querySelector<HTMLElement>('[data-doorway-focus], main h1, h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}
