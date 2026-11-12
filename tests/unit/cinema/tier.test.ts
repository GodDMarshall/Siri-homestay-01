import { describe, expect, it } from 'vitest';
import {
  detectCapabilities,
  detectTier,
  type MotionTier,
  type TierReason,
  type TierSignals,
} from '@/lib/cinema/tier';

/** A desktop with a mouse, a GPU and no stated preference: the full tier. */
const DESKTOP: TierSignals = {
  prefersReducedMotion: false,
  savedReduce: false,
  coarsePointer: false,
  viewportWidth: 1440,
  viewportHeight: 900,
  deviceMemory: 8,
  hardwareConcurrency: 8,
  saveData: false,
  webgl: 'hardware',
};

interface Row {
  name: string;
  change: Partial<TierSignals>;
  tier: MotionTier;
  webgl: boolean;
  reason: TierReason;
}

const ROWS: Row[] = [
  { name: 'desktop with a GPU', change: {}, tier: 'full', webgl: true, reason: 'desktop' },
  {
    name: 'browsers that do not report memory or cores',
    change: { deviceMemory: null, hardwareConcurrency: null },
    tier: 'full',
    webgl: true,
    reason: 'desktop',
  },
  {
    name: 'a 4 GB desktop',
    change: { deviceMemory: 4, hardwareConcurrency: 4 },
    tier: 'full',
    webgl: true,
    reason: 'desktop',
  },

  {
    name: 'the operating system asks for reduced motion',
    change: { prefersReducedMotion: true },
    tier: 'still',
    webgl: false,
    reason: 'reduced-motion',
  },
  {
    name: 'the visitor switched "Reduce motion" on',
    change: { savedReduce: true },
    tier: 'still',
    webgl: false,
    reason: 'saved-choice',
  },
  {
    name: 'no WebGL at all',
    change: { webgl: 'none' },
    tier: 'still',
    webgl: false,
    reason: 'no-webgl',
  },
  {
    name: 'reduced motion wins over everything else',
    change: { prefersReducedMotion: true, coarsePointer: true, viewportWidth: 390, saveData: true },
    tier: 'still',
    webgl: false,
    reason: 'reduced-motion',
  },
  {
    name: 'a phone without WebGL',
    change: { coarsePointer: true, viewportWidth: 390, webgl: 'none' },
    tier: 'still',
    webgl: false,
    reason: 'no-webgl',
  },

  {
    name: 'a phone',
    change: { coarsePointer: true, viewportWidth: 390, viewportHeight: 844 },
    tier: 'lite',
    webgl: true,
    reason: 'touch',
  },
  {
    name: 'a large tablet (touch, wide)',
    change: { coarsePointer: true, viewportWidth: 1180 },
    tier: 'lite',
    webgl: true,
    reason: 'touch',
  },
  {
    name: 'a narrow desktop window',
    change: { viewportWidth: 700 },
    tier: 'lite',
    webgl: true,
    reason: 'small-viewport',
  },
  {
    name: 'exactly 768 px wide is not small',
    change: { viewportWidth: 768 },
    tier: 'full',
    webgl: true,
    reason: 'desktop',
  },
  {
    name: '2 GB of memory',
    change: { deviceMemory: 2 },
    tier: 'lite',
    webgl: true,
    reason: 'low-memory',
  },
  {
    name: 'two cores',
    change: { hardwareConcurrency: 2 },
    tier: 'lite',
    webgl: true,
    reason: 'few-cores',
  },
  {
    name: 'Save-Data: lite, and no texture downloads',
    change: { saveData: true },
    tier: 'lite',
    webgl: false,
    reason: 'save-data',
  },
  {
    name: 'a phone with Save-Data',
    change: { coarsePointer: true, viewportWidth: 390, saveData: true },
    tier: 'lite',
    webgl: false,
    reason: 'touch',
  },
  {
    name: 'WebGL drawn by the CPU',
    change: { webgl: 'software' },
    tier: 'lite',
    webgl: false,
    reason: 'software-webgl',
  },
  {
    name: 'a phone with software WebGL',
    change: { coarsePointer: true, webgl: 'software' },
    tier: 'lite',
    webgl: false,
    reason: 'touch',
  },
];

describe('tier selection', () => {
  it.each(ROWS)('$name: $tier', ({ change, tier, webgl, reason }) => {
    const signals = { ...DESKTOP, ...change };
    expect(detectCapabilities(signals)).toEqual({ tier, webgl, reason });
    expect(detectTier(signals)).toBe(tier);
  });

  it('never reports usable WebGL on the still tier', () => {
    for (const row of ROWS) {
      const result = detectCapabilities({ ...DESKTOP, ...row.change });
      if (result.tier === 'still') expect(result.webgl).toBe(false);
    }
  });

  it('lets the test bench run the depth shader on a software renderer', () => {
    const signals: TierSignals = { ...DESKTOP, webgl: 'software' };
    expect(detectCapabilities(signals, { allowSoftwareWebgl: true })).toEqual({
      tier: 'full',
      webgl: true,
      reason: 'desktop',
    });
  });

  it('lets the test bench force a tier, without inventing WebGL', () => {
    const phone: TierSignals = { ...DESKTOP, coarsePointer: true, viewportWidth: 390 };
    expect(detectCapabilities(phone, { forceTier: 'full' })).toEqual({
      tier: 'full',
      webgl: true,
      reason: 'forced',
    });
    expect(detectCapabilities(DESKTOP, { forceTier: 'still' })).toEqual({
      tier: 'still',
      webgl: false,
      reason: 'forced',
    });
    expect(detectCapabilities({ ...DESKTOP, webgl: 'none' }, { forceTier: 'full' }).webgl).toBe(
      false,
    );
  });
});
