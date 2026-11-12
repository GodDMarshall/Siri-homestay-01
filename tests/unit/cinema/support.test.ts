import { describe, expect, it } from 'vitest';
import { allMedia, pickVariant } from '@/content/media';
import { softenDepth } from '@/lib/cinema/depth-soften';
import {
  acquireContext,
  liveContexts,
  releaseContext,
  touchContext,
  type ContextHolder,
} from '@/lib/cinema/gl-budget';
import {
  MOTION_COOKIE,
  htmlMotionAttribute,
  isReduceCookieValue,
  motionCookieString,
  readSavedReduce,
} from '@/lib/cinema/preference';
import { STAGE_UNIFORMS, STAGE_VERTEX_SHADER, stageFragmentShader } from '@/lib/cinema/shaders';
import { chooseVariant } from '@/lib/cinema/variants';

describe('chooseVariant', () => {
  it('makes the same choice as the manifest helper for every photograph', () => {
    const targets = [1, 320, 481, 768, 1000, 1348, 1500, 1920, 2600, 5000];
    const caps = [Number.POSITIVE_INFINITY, 2048, 1080, 512, 100];
    for (const item of allMedia) {
      for (const list of [item.webp, item.avif, item.depth]) {
        for (const target of targets) {
          for (const cap of caps) {
            expect(chooseVariant(list, target, cap)).toBe(pickVariant(list, target, cap));
          }
        }
      }
    }
  });

  it('refuses an empty list', () => {
    expect(() => chooseVariant([], 100)).toThrow();
  });
});

describe('the saved "Reduce motion" choice', () => {
  it('round-trips through a cookie string', () => {
    const saved = motionCookieString(true, true);
    expect(saved).toContain(`${MOTION_COOKIE}=reduce`);
    expect(saved).toContain('Path=/');
    expect(saved).toContain('SameSite=Lax');
    expect(saved).toContain('Secure');
    expect(saved).toContain('Max-Age=31536000');
    expect(readSavedReduce(`a=1; ${MOTION_COOKIE}=reduce; b=2`)).toBe(true);
  });

  it('clears the cookie when switched off', () => {
    const cleared = motionCookieString(false, false);
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).not.toContain('Secure');
  });

  it('reads nothing from unrelated or malformed cookies', () => {
    expect(readSavedReduce('')).toBe(false);
    expect(readSavedReduce('sh_motion=other')).toBe(false);
    expect(readSavedReduce('xsh_motion=reduce')).toBe(false);
    expect(readSavedReduce('flag; sh_session=abc')).toBe(false);
  });

  it('tells the root layout what to render on <html>', () => {
    expect(htmlMotionAttribute('reduce')).toBe('still');
    expect(htmlMotionAttribute(undefined)).toBeUndefined();
    expect(htmlMotionAttribute('anything')).toBeUndefined();
    expect(isReduceCookieValue(null)).toBe(false);
  });
});

describe('softenDepth', () => {
  const flat = (width: number, height: number, value: number) => ({
    data: new Uint8Array(width * height).fill(value),
    width,
    height,
  });

  it('leaves a flat depth map as it is', () => {
    const result = softenDepth(flat(12, 9, 140), 1, 2);
    expect(Array.from(result.data).every((value) => value === 140)).toBe(true);
  });

  it('does not change its input', () => {
    const input = flat(8, 8, 10);
    input.data[27] = 255;
    softenDepth(input, 1, 1);
    expect(input.data[27]).toBe(255);
    expect(input.data[28]).toBe(10);
  });

  it('spreads a near point outwards and turns its edge into a ramp', () => {
    const input = flat(21, 21, 20);
    const centre = 10 * 21 + 10;
    input.data[centre] = 220;
    const spread = softenDepth(input, 2, 0).data;
    // Dilation alone: a 5 x 5 block of the near value.
    expect(spread[centre - 2]).toBe(220);
    expect(spread[centre + 2 * 21 + 2]).toBe(220);
    expect(spread[centre - 3]).toBe(20);

    const soft = softenDepth(input, 2, 2).data;
    const row = Array.from({ length: 11 }, (_, offset) => soft[centre + offset] ?? 0);
    // From the centre outwards the values only fall, and by more than one step: a ramp.
    for (let index = 1; index < row.length; index += 1) {
      expect(row[index]).toBeLessThanOrEqual(row[index - 1] ?? 0);
    }
    expect(new Set(row).size).toBeGreaterThan(3);
    expect(row[row.length - 1]).toBe(20);
  });

  it('stays within the range of its input', () => {
    const input = flat(16, 10, 0);
    for (let index = 0; index < input.data.length; index += 1)
      input.data[index] = (index * 37) % 256;
    const result = softenDepth(input, 1, 2).data;
    expect(Math.min(...result)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...result)).toBeLessThanOrEqual(255);
    expect(result).toHaveLength(input.data.length);
  });
});

describe('the WebGL context budget', () => {
  const holder = (visible: boolean, onEvict?: () => void): ContextHolder & { evicted: number } => {
    const self = {
      evicted: 0,
      isVisible: () => visible,
      evict: () => {
        self.evicted += 1;
        onEvict?.();
        releaseContext(self);
      },
    };
    return self;
  };

  it('gives out contexts up to the limit, then takes one from the stage longest off screen', () => {
    const a = holder(false);
    const b = holder(false);
    const c = holder(true);
    expect(acquireContext(a, 2)).toBe(true);
    expect(acquireContext(b, 2)).toBe(true);
    touchContext(a);
    expect(acquireContext(c, 2)).toBe(true);
    expect(b.evicted).toBe(1);
    expect(a.evicted).toBe(0);
    expect(liveContexts()).toBe(2);
    releaseContext(a);
    releaseContext(c);
    expect(liveContexts()).toBe(0);
  });

  it('never takes a context from a stage that is on screen', () => {
    const a = holder(true);
    const b = holder(true);
    const c = holder(true);
    expect(acquireContext(a, 2)).toBe(true);
    expect(acquireContext(b, 2)).toBe(true);
    expect(acquireContext(c, 2)).toBe(false);
    expect(a.evicted + b.evicted).toBe(0);
    releaseContext(a);
    releaseContext(b);
  });

  it('asking twice is one context', () => {
    const a = holder(true);
    expect(acquireContext(a, 1)).toBe(true);
    expect(acquireContext(a, 1)).toBe(true);
    expect(liveContexts()).toBe(1);
    releaseContext(a);
  });
});

describe('shader sources', () => {
  const fragment = stageFragmentShader(10, 3);

  it('declare every uniform the renderer sets, and nothing else', () => {
    const declared = Array.from(
      fragment.matchAll(/uniform\s+\w+\s+(u_\w+);/g),
      (match) => match[1],
    );
    expect(new Set(declared)).toEqual(new Set(STAGE_UNIFORMS));
  });

  it('stay within GLSL ES 1.00, which WebGL 1 and WebGL 2 both accept', () => {
    for (const source of [STAGE_VERTEX_SHADER, fragment]) {
      expect(source).not.toMatch(/#version/);
      expect(source).not.toMatch(/\btexture\(/);
      expect(source).not.toMatch(/\b(in|out)\s+(vec|float)/);
    }
    expect(fragment).toContain('GL_FRAGMENT_PRECISION_HIGH');
    expect(fragment).toContain('gl_FragColor');
  });

  it('take their loop lengths from the tier', () => {
    expect(fragment).toContain('#define STEPS 10');
    expect(fragment).toContain('#define REFINE 3');
    expect(stageFragmentShader(6.4, 0)).toContain('#define STEPS 6');
  });
});
