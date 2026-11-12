// The motion tier as shared client state. The hardware signals are read once per page load (the
// tier does not flip while someone resizes a window); the two things a visitor can change while
// the page is open, the operating-system preference and the "Reduce motion" switch, are followed
// live. Browser only: `getMotionState` must not run on the server (use `serverMotionState`).

import { motionCookieString, readSavedReduce } from './preference';
import {
  detectCapabilities,
  probeWebgl,
  readTierSignals,
  type MotionTier,
  type TierReason,
  type TierSignals,
  type WebglSupport,
} from './tier';

export interface MotionState {
  tier: MotionTier;
  /** Depth stages may open a WebGL context. */
  webgl: boolean;
  /** The visitor's saved "Reduce motion" choice. */
  reduced: boolean;
  /** The operating system asks for reduced motion; the switch cannot override it. */
  systemReduced: boolean;
  /** False during server rendering and hydration, true once the device has been examined. */
  ready: boolean;
  reason: TierReason | 'pending';
}

const SERVER_STATE: MotionState = {
  tier: 'still',
  webgl: false,
  reduced: false,
  systemReduced: false,
  ready: false,
  reason: 'pending',
};
const SERVER_STATE_REDUCED: MotionState = { ...SERVER_STATE, reduced: true };

/** What components render with on the server and while hydrating. */
export function serverMotionState(initialReduced: boolean): MotionState {
  return initialReduced ? SERVER_STATE_REDUCED : SERVER_STATE;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const WEBGL_CACHE_KEY = 'sh:webgl';
/** Test bench switches, kept for the browser session only. */
const OVERRIDE_KEY = 'sh:motion-override';
const SOFTWARE_WEBGL_KEY = 'sh:motion-software-webgl';

function sessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function sessionSet(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; the setting then lasts until the page is reloaded.
  }
}

function isWebglSupport(value: string | null): value is WebglSupport {
  return value === 'hardware' || value === 'software' || value === 'none';
}

function isTier(value: string | null): value is MotionTier {
  return value === 'full' || value === 'lite' || value === 'still';
}

function detectWebgl(): WebglSupport {
  const cached = sessionGet(WEBGL_CACHE_KEY);
  if (isWebglSupport(cached)) return cached;
  const support = probeWebgl(document);
  sessionSet(WEBGL_CACHE_KEY, support);
  return support;
}

let baseSignals: TierSignals | null = null;
let state: MotionState | null = null;
let override: MotionTier | null = null;
let allowSoftwareWebgl = false;
const listeners = new Set<() => void>();
let mediaQuery: MediaQueryList | null = null;

function compute(): MotionState {
  if (!baseSignals) {
    const storedOverride = sessionGet(OVERRIDE_KEY);
    override = isTier(storedOverride) ? storedOverride : null;
    allowSoftwareWebgl = sessionGet(SOFTWARE_WEBGL_KEY) === '1';
    baseSignals = readTierSignals(window, {
      savedReduce: readSavedReduce(document.cookie),
      webgl: detectWebgl(),
    });
  }
  const signals: TierSignals = {
    ...baseSignals,
    prefersReducedMotion: window.matchMedia(REDUCED_MOTION_QUERY).matches,
    savedReduce: readSavedReduce(document.cookie),
  };
  const capabilities = detectCapabilities(signals, { forceTier: override, allowSoftwareWebgl });
  return {
    tier: capabilities.tier,
    webgl: capabilities.webgl,
    reduced: signals.savedReduce,
    systemReduced: signals.prefersReducedMotion,
    ready: true,
    reason: capabilities.reason,
  };
}

function sameState(a: MotionState, b: MotionState): boolean {
  return (
    a.tier === b.tier &&
    a.webgl === b.webgl &&
    a.reduced === b.reduced &&
    a.systemReduced === b.systemReduced &&
    a.ready === b.ready &&
    a.reason === b.reason
  );
}

function refresh(): void {
  const next = compute();
  if (state && sameState(state, next)) return;
  state = next;
  for (const listener of Array.from(listeners)) listener();
}

/** The current state; examines the device on first call. */
export function getMotionState(): MotionState {
  state ??= compute();
  return state;
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  if (!mediaQuery) {
    mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
    mediaQuery.addEventListener('change', refresh);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && mediaQuery) {
      mediaQuery.removeEventListener('change', refresh);
      mediaQuery = null;
    }
  };
}

/** Saves (or clears) the visitor's "Reduce motion" choice and applies it at once. */
export function setReducedMotion(reduce: boolean): void {
  document.cookie = motionCookieString(reduce, window.location.protocol === 'https:');
  refresh();
}

/** Test bench: the tier forced for this browser session, if any. */
export function getMotionOverride(): MotionTier | null {
  getMotionState();
  return override;
}

/** Test bench: force a tier for this browser session (`null` returns to detection). */
export function setMotionOverride(tier: MotionTier | null): void {
  getMotionState();
  override = tier;
  sessionSet(OVERRIDE_KEY, tier);
  refresh();
}

export function isSoftwareWebglAllowed(): boolean {
  getMotionState();
  return allowSoftwareWebgl;
}

/** Test bench: let a CPU-drawn WebGL run the depth shader (headless browsers have no GPU). */
export function setSoftwareWebglAllowed(allowed: boolean): void {
  getMotionState();
  allowSoftwareWebgl = allowed;
  sessionSet(SOFTWARE_WEBGL_KEY, allowed ? '1' : null);
  refresh();
}

/** The signals the tier was decided from, for the test bench readout. */
export function getTierSignals(): TierSignals | null {
  getMotionState();
  return baseSignals;
}

/**
 * Writes the tier to `<html data-motion>` so stylesheets can follow it, and keeps it there: a
 * re-render of the root layout would otherwise put back whatever the server rendered.
 * Returns the function that stops guarding.
 */
export function guardMotionAttribute(getTier: () => MotionTier): () => void {
  const root = document.documentElement;
  const apply = () => {
    const tier = getTier();
    if (root.dataset.motion !== tier) root.dataset.motion = tier;
  };
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(root, { attributes: true, attributeFilter: ['data-motion'] });
  return () => observer.disconnect();
}
