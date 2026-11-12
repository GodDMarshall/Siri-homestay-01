import { describe, expect, it } from 'vitest';
import { getMedia } from '@/content/media';
import {
  DOORWAY_WATCHDOG_MS,
  clipBoxes,
  doorKeyframes,
  layerPlacement,
  planDoorway,
  rectsDiffer,
  settleKeyframes,
  type DoorPlanInput,
} from '@/lib/cinema/door-camera';
import {
  applyPlacement,
  coverRect,
  doorCamera,
  regionFillRect,
  regionRect,
  zoomRect,
  type Rect,
} from '@/lib/cinema/geometry';

const corners = (rect: Rect) => [
  { x: rect.x, y: rect.y },
  { x: rect.x + rect.width, y: rect.y },
  { x: rect.x, y: rect.y + rect.height },
  { x: rect.x + rect.width, y: rect.y + rect.height },
];

const contains = (outer: Rect, inner: Rect, slack = 0.01) =>
  outer.x <= inner.x + slack &&
  outer.y <= inner.y + slack &&
  outer.x + outer.width >= inner.x + inner.width - slack &&
  outer.y + outer.height >= inner.y + inner.height - slack;

describe('the door camera', () => {
  const viewport: Rect = { x: 0, y: 0, width: 1440, height: 900 };

  it("maps the region's corners onto the viewport's corners when the shapes match", () => {
    const aspect = 1.5;
    // A region with the proportions of the viewport: (w * aspect) / h = 1.6.
    const region = { x: 0.2, y: 0.3, w: 0.32, h: 0.3 };
    const focus = { x: 0.3, y: 0.6 };
    const camera = doorCamera(viewport, aspect, focus, region);

    const regionOnPage = regionRect(camera.from, region);
    const mapped = corners(regionOnPage).map((corner) =>
      applyPlacement(camera.from, camera.placement, corner),
    );
    corners(viewport).forEach((corner, index) => {
      expect(mapped[index]?.x).toBeCloseTo(corner.x, 6);
      expect(mapped[index]?.y).toBeCloseTo(corner.y, 6);
    });
  });

  it('starts from the photograph as object-fit: cover shows it, focus point respected', () => {
    const camera = doorCamera(viewport, 2, { x: 0.25, y: 0.5 }, { x: 0.1, y: 0.1, w: 0.2, h: 0.5 });
    // A 2:1 photograph in a 1.6:1 viewport is cropped left and right: 1800 px wide, and a
    // quarter of the 360 px overflow hangs off the left edge.
    expect(camera.from).toEqual({ x: -90, y: 0, width: 1800, height: 900 });
    expect(camera.from).toEqual(coverRect(viewport, 2, { x: 0.25, y: 0.5 }));
  });

  it.each(['ext-entrance', 'ext-door-path', 'ext-path-night'] as const)(
    'makes the door of %s cover the whole viewport, centred',
    (id) => {
      const item = getMedia(id);
      const door = item.regions?.door;
      expect(door).toBeDefined();
      if (!door) return;
      for (const view of [viewport, { x: 0, y: 0, width: 390, height: 844 }]) {
        const camera = doorCamera(view, item.aspectRatio, item.focus, door);
        const opening = regionRect(camera.to, door);
        expect(contains(opening, view)).toBe(true);
        // It touches the viewport on one axis exactly: no more zoom than needed.
        const fitsWidth = Math.abs(opening.width - view.width) < 0.01;
        const fitsHeight = Math.abs(opening.height - view.height) < 0.01;
        expect(fitsWidth || fitsHeight).toBe(true);
        expect(opening.x + opening.width / 2).toBeCloseTo(view.width / 2, 6);
        expect(opening.y + opening.height / 2).toBeCloseTo(view.height / 2, 6);
        expect(camera.zoom).toBeGreaterThan(1);
      }
    },
  );

  it('contain keeps the whole region in view instead', () => {
    const region = { x: 0.1, y: 0.1, w: 0.1, h: 0.6 };
    const opening = regionRect(regionFillRect(viewport, 1.5, region, 'contain'), region);
    expect(contains(viewport, opening)).toBe(true);
    expect(opening.height).toBeCloseTo(viewport.height, 6);
  });
});

describe('zoomRect', () => {
  const from: Rect = { x: 0, y: -30, width: 1440, height: 960 };
  const to: Rect = { x: -240, y: -1100, width: 7400, height: 4933.33 };

  it('starts and ends on the two placements', () => {
    const start = zoomRect(from, to, 0);
    const end = zoomRect(from, to, 1);
    expect(start.x).toBeCloseTo(from.x, 6);
    expect(start.width).toBeCloseTo(from.width, 6);
    expect(end.x).toBeCloseTo(to.x, 6);
    expect(end.y).toBeCloseTo(to.y, 6);
    expect(end.width).toBeCloseTo(to.width, 6);
  });

  it('grows by equal factors in equal steps (a constant walking pace)', () => {
    const a = zoomRect(from, to, 0.25).width;
    const b = zoomRect(from, to, 0.5).width;
    const c = zoomRect(from, to, 0.75).width;
    expect(b / a).toBeCloseTo(c / b, 9);
  });

  it('keeps one point of the screen fixed throughout', () => {
    const ratio = to.width / from.width;
    const pivotX = (to.x - ratio * from.x) / (1 - ratio);
    for (const t of [0, 0.3, 0.6, 1]) {
      const rect = zoomRect(from, to, t);
      const u = (pivotX - from.x) / from.width;
      expect(rect.x + u * rect.width).toBeCloseTo(pivotX, 6);
    }
  });

  it('slides without scaling when the sizes are equal', () => {
    const moved = zoomRect(from, { ...from, x: 100, y: 50 }, 0.5);
    expect(moved).toEqual({ x: 50, y: 10, width: 1440, height: 960 });
  });
});

function planInput(
  doorId: 'ext-entrance' | 'ext-door-path' | 'ext-path-night',
  roomId: 'garden-bed' | 'timber-bed' | 'white-bed',
  view: { width: number; height: number },
  tier: 'full' | 'lite',
): DoorPlanInput {
  const door = getMedia(doorId);
  const room = getMedia(roomId);
  const region = door.regions?.door;
  if (!region) throw new Error(`${doorId} has no door region`);
  const box: Rect = {
    x: view.width * 0.1,
    y: view.height * 0.2,
    width: view.width * 0.26,
    height: view.height * 0.45,
  };
  return {
    viewport: view,
    tier,
    origin: { box, bitmap: coverRect(box, door.aspectRatio, door.focus) },
    door: { aspect: door.aspectRatio, focus: door.focus, region },
    room: { aspect: room.aspectRatio, focus: room.focus },
    light: door.tags.includes('night') ? 'night' : 'day',
  };
}

const JOURNEYS = [
  ['ext-entrance', 'garden-bed'],
  ['ext-door-path', 'timber-bed'],
  ['ext-path-night', 'white-bed'],
] as const;

describe('planDoorway', () => {
  const desktop = { width: 1440, height: 900 };
  const phone = { width: 390, height: 844 };

  it.each(JOURNEYS)('%s to %s: starts on the card and ends in the room', (doorId, roomId) => {
    const input = planInput(doorId, roomId, desktop, 'full');
    const plan = planDoorway(input);
    const screen: Rect = { x: 0, y: 0, ...desktop };
    const first = plan.samples[0];
    const last = plan.samples[plan.samples.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    if (!first || !last) return;

    // First frame: exactly what the card shows, cropped to the card's box.
    expect(rectsDiffer(first.door, input.origin.bitmap ?? screen, 0.01)).toBe(false);
    expect(rectsDiffer(first.doorClip, input.origin.box, 0.01)).toBe(false);
    expect(first.backdrop).toBe(0);
    expect(first.portal).toBe(0);

    // Last frame: the door opening covers the screen and the room photograph sits where a
    // full-screen, cover-fitted hero would show it.
    expect(contains(regionRect(last.door, input.door.region), screen)).toBe(true);
    expect(last.portalClip).toEqual(screen);
    expect(last.room).toEqual(coverRect(screen, input.room.aspect, input.room.focus));
    expect(last.room).toEqual(plan.layout.room);
    expect(last.backdrop).toBe(1);
    expect(last.portal).toBe(1);
    expect(last.roomOpacity).toBe(1);
    expect(last.roomVeil).toBe(0);
  });

  it.each(JOURNEYS)('%s to %s: every frame is sound', (doorId, roomId) => {
    for (const [view, tier] of [
      [desktop, 'full'],
      [phone, 'lite'],
    ] as const) {
      const input = planInput(doorId, roomId, view, tier);
      const plan = planDoorway(input);
      const screen: Rect = { x: 0, y: 0, ...view };
      let previousWidth = 0;
      let previousOffset = -1;
      for (const sample of plan.samples) {
        // Time runs forward and the camera never backs away.
        expect(sample.offset).toBeGreaterThan(previousOffset);
        expect(sample.door.width).toBeGreaterThanOrEqual(previousWidth - 1e-6);
        previousOffset = sample.offset;
        previousWidth = sample.door.width;
        // Clips stay on screen; the exterior fills its clip and the room fills the opening, so
        // no frame can show a gap.
        expect(contains(screen, sample.doorClip)).toBe(true);
        expect(contains(screen, sample.portalClip)).toBe(true);
        expect(contains(sample.door, sample.doorClip, 0.05)).toBe(true);
        if (sample.portal > 0) expect(contains(sample.room, sample.portalClip, 0.05)).toBe(true);
        for (const value of [
          sample.backdrop,
          sample.portal,
          sample.roomOpacity,
          sample.exteriorVeil,
          sample.roomVeil,
          sample.doorOpacity,
        ]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('the old page is hidden before the route may change', () => {
    const plan = planDoorway(planInput('ext-entrance', 'garden-bed', desktop, 'full'));
    for (const sample of plan.samples) {
      if (sample.offset * plan.durationMs >= plan.coverAtMs) expect(sample.backdrop).toBe(1);
    }
  });

  it('keeps to the time budget on both tiers', () => {
    for (const [doorId, roomId] of JOURNEYS) {
      const full = planDoorway(planInput(doorId, roomId, desktop, 'full'));
      const fullTotal = full.durationMs + full.dissolveMs;
      expect(fullTotal).toBeGreaterThanOrEqual(1400);
      expect(fullTotal).toBeLessThanOrEqual(2200);
      // Even with the settling move there is time left before the watchdog.
      expect(fullTotal + full.settleMs).toBeLessThan(DOORWAY_WATCHDOG_MS);

      const lite = planDoorway(planInput(doorId, roomId, phone, 'lite'));
      const liteTotal = lite.durationMs + lite.dissolveMs;
      expect(liteTotal).toBeGreaterThanOrEqual(750);
      expect(liteTotal).toBeLessThanOrEqual(1000);
    }
  });

  it('a longer walk takes longer', () => {
    const near = planDoorway(planInput('ext-entrance', 'garden-bed', desktop, 'full'));
    const far = planDoorway(planInput('ext-path-night', 'white-bed', desktop, 'full'));
    expect(far.zoom).toBeGreaterThan(near.zoom);
    expect(far.durationMs).toBeGreaterThan(near.durationMs);
  });

  it('fades the doorway photograph in when the card shows some other picture', () => {
    const input = planInput('ext-entrance', 'garden-bed', desktop, 'full');
    const plan = planDoorway({ ...input, origin: { box: input.origin.box, bitmap: null } });
    expect(plan.samples[0]?.doorOpacity).toBe(0);
    expect(plan.samples[plan.samples.length - 1]?.doorOpacity).toBe(1);
  });

  it('has no lift when the journey starts from a full-screen photograph', () => {
    const input = planInput('ext-entrance', 'garden-bed', desktop, 'full');
    const screen: Rect = { x: 0, y: 0, ...desktop };
    const fullScreen = coverRect(screen, input.door.aspect, input.door.focus);
    const plan = planDoorway({ ...input, origin: { box: screen, bitmap: fullScreen } });
    const first = plan.samples[0];
    expect(first && rectsDiffer(first.door, fullScreen, 1e-6)).toBe(false);
    expect(plan.samples[1]?.door.width).toBeGreaterThan(fullScreen.width);
  });
});

describe('clip boxes', () => {
  const viewport = { width: 1440, height: 900 };

  it('two translated boxes of viewport size overlap in exactly the clip', () => {
    const clip: Rect = { x: 120, y: 80, width: 400, height: 500 };
    const boxes = clipBoxes(clip, viewport);
    const outer: Rect = { x: boxes.outer.x, y: boxes.outer.y, ...viewport };
    const inner: Rect = {
      x: boxes.outer.x + boxes.inner.x,
      y: boxes.outer.y + boxes.inner.y,
      ...viewport,
    };
    const left = Math.max(outer.x, inner.x);
    const top = Math.max(outer.y, inner.y);
    const right = Math.min(outer.x + outer.width, inner.x + inner.width);
    const bottom = Math.min(outer.y + outer.height, inner.y + inner.height);
    expect({ x: left, y: top, width: right - left, height: bottom - top }).toEqual(clip);
    expect(boxes.origin).toEqual({ x: 120, y: 80 });
  });

  it('a clip of the whole viewport moves nothing', () => {
    const boxes = clipBoxes({ x: 0, y: 0, ...viewport }, viewport);
    expect(boxes.outer).toEqual({ x: 0, y: 0 });
    expect(boxes.inner).toEqual({ x: 0, y: 0 });
  });

  it('places a layer relative to the inner box so that it lands on its screen rectangle', () => {
    const clip: Rect = { x: 120, y: 80, width: 400, height: 500 };
    const boxes = clipBoxes(clip, viewport);
    const bitmap: Rect = { x: -300, y: -40, width: 2880, height: 1920 };
    const placement = layerPlacement(bitmap, { width: 1440, height: 960 }, boxes.origin);
    expect(boxes.origin.x + placement.x).toBe(bitmap.x);
    expect(boxes.origin.y + placement.y).toBe(bitmap.y);
    expect(placement.scale).toBe(2);
  });

  it('keyframes are linear in the sampled rectangles, so layers stay registered between samples', () => {
    const plan = planDoorway(planInput('ext-entrance', 'garden-bed', viewport, 'full'));
    const frames = doorKeyframes(plan, viewport);
    expect(frames.doorImage).toHaveLength(plan.samples.length);
    expect(frames.portalOuter).toHaveLength(plan.samples.length);
    expect(frames.backdrop[0]).toEqual({ offset: 0, opacity: 0 });
    const last = frames.roomImage[frames.roomImage.length - 1];
    expect(last?.offset).toBe(1);
    // The room photograph ends untransformed apart from its layout offset.
    expect(last?.transform).toBe(
      `translate3d(${plan.layout.room.x}px, ${plan.layout.room.y}px, 0px) scale(1)`,
    );
    for (const frame of frames.doorImage) {
      expect(frame.transform).toMatch(
        /^translate3d\(-?[\d.]+px, -?[\d.]+px, 0px\) scale\([\d.]+\)$/,
      );
    }
  });

  it('the settling move starts where the plan ended and lands on the hero', () => {
    const plan = planDoorway(planInput('ext-door-path', 'timber-bed', viewport, 'full'));
    const heroBox: Rect = { x: 144, y: 96, width: 1152, height: 576 };
    const heroBitmap = coverRect(heroBox, 1.5, { x: 0.36, y: 0.62 });
    const settle = settleKeyframes(plan, viewport, heroBox, heroBitmap);
    const main = doorKeyframes(plan, viewport);
    expect(settle.roomImage[0].transform).toBe(
      main.roomImage[main.roomImage.length - 1]?.transform,
    );
    expect(settle.portalOuter[0].transform).toBe('translate3d(0px, 0px, 0px)');
    // End: the clip is the hero's box and the photograph is the hero's bitmap.
    const end = clipBoxes(heroBox, viewport);
    expect(settle.portalOuter[1].transform).toBe(
      `translate3d(${end.outer.x}px, ${end.outer.y}px, 0px)`,
    );
    const scale = heroBitmap.width / plan.layout.room.width;
    expect(settle.roomImage[1].transform).toContain(`scale(${Math.round(scale * 1e6) / 1e6})`);
  });
});
