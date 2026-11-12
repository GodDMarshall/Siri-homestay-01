// Integrity of src/content/scenes.ts: the data that binds the words of the homepage to
// photographs, camera moves and timing. A scene can be retimed or reframed there without
// touching a component; these tests are what keeps such an edit safe.

import { describe, expect, it } from 'vitest';

import { splitSentences } from '@/components/home/sentences';
import { getHomeScene, homeScenes, type HomeSceneId } from '@/content/home';
import { roadSketch } from '@/content/location';
import { findMedia } from '@/content/media';
import {
  cropGuards,
  filmActOrder,
  filmActs,
  printAspectRatio,
  sceneBindings,
  sceneSectionId,
  stillPlateMaxAspect,
  uprightScreen,
  type FilmAct,
  type FilmFrame,
  type FilmStage,
} from '@/content/scenes';
import {
  STAGE_LIMITS,
  frameLifetime,
  sampleCamera,
  stageMargin,
  stageOverscan,
} from '@/lib/cinema/camera';
import { cameraWindow, restFraming, type UvWindow } from '@/lib/cinema/geometry';

const acts: FilmAct[] = filmActOrder.map((id) => filmActs[id]);
const EPSILON = 1e-6;

function mediaOf(id: string) {
  const item = findMedia(id);
  if (!item) throw new Error(`"${id}" is not in the photograph manifest.`);
  return item;
}

/** Every photograph id in the scene data, with where it was found. */
function collectMediaIds(value: unknown, path: string, found: { path: string; id: string }[]) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectMediaIds(entry, `${path}[${index}]`, found));
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'mediaId' && typeof child === 'string')
      found.push({ path: `${path}.${key}`, id: child });
    else collectMediaIds(child, `${path}.${key}`, found);
  }
}

/**
 * Shapes (width over height) of the box a film stage is drawn in. On a wide screen it is the
 * whole viewport; on an upright one it is the upper part of it (`uprightScreen`).
 */
function stageBoxAspects(): number[] {
  const viewports = [
    0.42, 0.46, 0.5, 0.5625, 0.6, 0.66, 0.75, 0.8, 0.801, 0.9, 1, 1.2, 1.333, 1.5, 1.6, 1.778, 2,
    2.37, 3,
  ];
  return viewports.map((aspect) =>
    aspect <= uprightScreen.maxViewportAspect ? aspect / uprightScreen.pictureShare : aspect,
  );
}

interface FramedWindow {
  rest: UvWindow;
  window: UvWindow;
}

/** The part of a photograph on screen at every key of a frame's camera, and half-way between. */
function windowsOf(stage: FilmStage, frame: FilmFrame, boxAspect: number): FramedWindow[] {
  const item = mediaOf(frame.mediaId);
  const focus = frame.focus ?? item.focus;
  const anchor = frame.anchor ?? focus;
  const margin = stageMargin(item.aspectRatio, stage.strength, stage.focalDepth);
  const framing = restFraming(
    boxAspect,
    item.aspectRatio,
    focus,
    margin,
    stageOverscan(item.aspectRatio, stage.strength, stage.focalDepth),
  );
  const moments = new Set<number>([0, 1]);
  frame.camera.forEach((key, index) => {
    moments.add(key.at);
    const next = frame.camera[index + 1];
    if (next) moments.add((key.at + next.at) / 2);
  });
  return Array.from(moments).map((at) => {
    const pose = sampleCamera(frame.camera, at);
    // The drift that plays once on arrival multiplies the zoom of every pose.
    const zoom = pose.zoom * (stage.drift?.zoom ?? 1);
    return {
      rest: framing.window,
      window: cameraWindow(framing.window, zoom, { x: pose.panX, y: pose.panY }, anchor, margin),
    };
  });
}

describe('scene bindings', () => {
  it('has an entry for every scene of the homepage', () => {
    expect(Object.keys(sceneBindings).sort()).toEqual(homeScenes.map((scene) => scene.id).sort());
  });

  it('names only photographs that are in the manifest', () => {
    const found: { path: string; id: string }[] = [];
    collectMediaIds({ filmActs, sceneBindings, cropGuards }, 'scenes', found);
    expect(found.length).toBeGreaterThan(15);
    const missing = found
      .filter(({ id }) => !findMedia(id))
      .map(({ path, id }) => `${path}: ${id}`);
    expect(missing).toEqual([]);
  });

  it('shows each scene with photographs the content lists for it', () => {
    for (const scene of homeScenes) {
      const binding = sceneBindings[scene.id];
      const used =
        binding.kind === 'reading'
          ? binding.prints.map((print) => print.mediaId)
          : filmActs[binding.act].beats
              .filter((beat) => beat.scene === scene.id)
              .flatMap((beat) => beat.still.plates.map((plate) => plate.mediaId));
      const outside = used.filter((id) => !scene.mediaIds.includes(id));
      expect(outside, `photographs of "${scene.id}" that home.ts does not list`).toEqual([]);
      if (binding.kind === 'film') expect(used.length, scene.id).toBeGreaterThan(0);
    }
  });

  it('uses every photograph the content lists for a reading scene that has prints', () => {
    for (const scene of homeScenes) {
      const binding = sceneBindings[scene.id];
      if (binding.kind !== 'reading' || binding.prints.length === 0) continue;
      expect(binding.prints.map((print) => print.mediaId).sort(), scene.id).toEqual(
        [...scene.mediaIds].sort(),
      );
    }
  });

  it('finds every scene in a section of the page', () => {
    expect(sceneSectionId('morning')).toBe('arrival');
    expect(sceneSectionId('grounds')).toBe('grounds');
    for (const scene of homeScenes) {
      const binding = sceneBindings[scene.id];
      expect(sceneSectionId(scene.id)).toBe(binding.kind === 'film' ? binding.act : scene.id);
    }
  });

  it('gives each print a shape, a gentle drift and a focus inside the photograph', () => {
    for (const [id, binding] of Object.entries(sceneBindings)) {
      if (binding.kind !== 'reading') continue;
      for (const print of binding.prints) {
        expect(printAspectRatio(print.aspect), `${id} ${print.mediaId}`).toBeGreaterThan(0.5);
        expect(print.drift).toBeGreaterThanOrEqual(0);
        expect(print.drift).toBeLessThanOrEqual(0.15);
        if (print.focus) {
          expect(print.focus.x).toBeGreaterThanOrEqual(0);
          expect(print.focus.x).toBeLessThanOrEqual(1);
          expect(print.focus.y).toBeGreaterThanOrEqual(0);
          expect(print.focus.y).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('spells the way in with named stops of the road sketch, ending at the homestay', () => {
    const binding = sceneBindings['finding-us'];
    expect(binding.kind).toBe('reading');
    if (binding.kind !== 'reading') return;
    const route = binding.route ?? [];
    expect(route.length).toBeGreaterThan(2);
    for (const stop of route) {
      if ('road' in stop) {
        const road = roadSketch.roads.find((candidate) => candidate.id === stop.road);
        expect(road?.name, stop.road).toBeTruthy();
      } else {
        const node = roadSketch.nodes.find((candidate) => candidate.id === stop.node);
        expect(node?.label, stop.node).toBeTruthy();
      }
    }
    expect(route[route.length - 1]).toEqual({ node: 'homestay' });
  });
});

describe('film acts', () => {
  it('lists every act once, in page order', () => {
    expect([...filmActOrder].sort()).toEqual(Object.keys(filmActs).sort());
    for (const id of filmActOrder) expect(filmActs[id].id).toBe(id);
  });

  it('keeps pinned acts short enough not to trap the visitor', () => {
    for (const act of acts) {
      expect(act.length.full, act.id).toBeGreaterThanOrEqual(1);
      expect(act.length.lite, act.id).toBeGreaterThanOrEqual(1);
      expect(act.length.lite, act.id).toBeLessThanOrEqual(act.length.full);
      // Pinned for at most three screens on a desktop and two on a phone.
      expect(act.length.full - 1, act.id).toBeLessThanOrEqual(3);
      expect(act.length.lite - 1, act.id).toBeLessThanOrEqual(2);
    }
    const phoneScreens = acts.reduce((sum, act) => sum + act.length.lite, 0);
    expect(phoneScreens).toBeLessThanOrEqual(7);
  });

  it('belongs to the scenes that are bound to it, and only to those', () => {
    for (const act of acts) {
      const bound = homeScenes
        .filter((scene) => {
          const binding = sceneBindings[scene.id];
          return binding.kind === 'film' && binding.act === act.id;
        })
        .map((scene) => scene.id);
      const shown = Array.from(new Set(act.beats.map((beat) => beat.scene)));
      expect(shown.sort(), act.id).toEqual([...bound].sort());
    }
  });

  it('gives every film scene its heading exactly once, before its other captions', () => {
    for (const act of acts) {
      const scenes = Array.from(new Set(act.beats.map((beat) => beat.scene)));
      for (const scene of scenes) {
        const beats = act.beats.filter((beat) => beat.scene === scene);
        expect(beats.filter((beat) => beat.heading).length, `${act.id} ${scene}`).toBe(1);
        expect(beats[0]?.heading, `${act.id} ${scene}`).toBe(true);
      }
    }
  });

  it('shows every sentence of a scene once, and a link at most once', () => {
    for (const act of acts) {
      const scenes = Array.from(new Set(act.beats.map((beat) => beat.scene)));
      for (const scene of scenes) {
        const parts = act.beats
          .filter((beat) => beat.scene === scene)
          .map((beat) => beat.sentences);
        expect(
          parts.join('+') === 'all' || parts.join('+') === 'first+rest',
          `${act.id} ${scene}: ${parts.join('+')}`,
        ).toBe(true);
        if (parts.includes('rest')) {
          const text = getHomeScene(scene)?.text ?? '';
          expect(splitSentences(text).length, `${scene} needs a second sentence`).toBeGreaterThan(
            1,
          );
        }
        const links = act.beats.filter((beat) => beat.scene === scene && beat.link);
        expect(links.length, `${act.id} ${scene}`).toBeLessThanOrEqual(1);
        if (getHomeScene(scene)?.link) expect(links.length, `${act.id} ${scene}`).toBe(1);
      }
    }
  });

  it('never stacks two captions: one has left before the next arrives', () => {
    for (const act of acts) {
      for (const shape of ['wide', 'upright'] as const) {
        const ranges = act.beats.map((beat) =>
          shape === 'wide' ? { from: beat.from, to: beat.to } : beat.upright,
        );
        ranges.forEach((range, index) => {
          const label = `${act.id} beat ${index} (${shape})`;
          expect(range.from, label).toBeGreaterThanOrEqual(0);
          expect(range.to, label).toBeLessThanOrEqual(1);
          expect(range.from, label).toBeLessThan(range.to);
          const next = ranges[index + 1];
          if (!next) return;
          // Gone at `to + fade`; the next starts to arrive at `from - fade`.
          expect(range.to + act.fade, label).toBeLessThanOrEqual(next.from - act.fade + EPSILON);
        });
        expect(ranges[0]?.from, `${act.id} opens with words`).toBe(0);
        expect(ranges[ranges.length - 1]?.to, `${act.id} ends with words`).toBe(1);
      }
      expect(act.fade).toBeGreaterThan(0);
      expect(act.fade).toBeLessThanOrEqual(0.12);
    }
  });

  it('lays the stages out in order: the first is always there, the rest fade in', () => {
    for (const act of acts) {
      expect(act.stages.length, act.id).toBeGreaterThan(0);
      expect(act.stages.length, `${act.id}: the engine's budget on a phone`).toBeLessThanOrEqual(2);
      act.stages.forEach((stage, index) => {
        const label = `${act.id} stage ${index}`;
        expect(stage.frames.length, label).toBeGreaterThan(0);
        if (index === 0) {
          expect(stage.enter, label).toBeNull();
          return;
        }
        expect(stage.enter, label).not.toBeNull();
        if (!stage.enter) return;
        expect(stage.enter.from, label).toBeGreaterThan(0);
        expect(stage.enter.from, label).toBeLessThan(stage.enter.to);
        expect(stage.enter.to, label).toBeLessThanOrEqual(1);
        // Its first photograph is shown alone only once the stage is fully in.
        expect(stage.frames[0]?.at ?? 0, label).toBeGreaterThanOrEqual(stage.enter.to - EPSILON);
      });
      // A sequence of photographs is drawn with WebGL on the full tier only (docs/MOTION.md).
      for (const stage of act.stages) {
        if (stage.frames.length > 1) expect(stage.webgl, act.id).toBe('full');
      }
    }
  });

  it('orders the photographs of a stage and shows each caption while its photograph is up', () => {
    for (const act of acts) {
      act.stages.forEach((stage, stageIndex) => {
        const stops = stage.frames.map((frame) => frame.at);
        stops.forEach((at, index) => {
          const label = `${act.id} stage ${stageIndex} frame ${index}`;
          expect(at, label).toBeGreaterThanOrEqual(0);
          expect(at, label).toBeLessThanOrEqual(1);
          if (index > 0) expect(at, label).toBeGreaterThan(stops[index - 1] ?? 0);
        });
        stage.frames.forEach((frame, index) => {
          const label = `${act.id} ${frame.mediaId}`;
          const life = frameLifetime(stops, stage.overlap, index);
          expect(frame.caption.from, label).toBeLessThan(frame.caption.to);
          expect(frame.caption.from, label).toBeGreaterThanOrEqual(life.start - EPSILON);
          expect(frame.caption.to, label).toBeLessThanOrEqual(life.end + EPSILON);
          const next = stage.frames[index + 1];
          if (next) expect(frame.caption.to, label).toBeLessThan(next.caption.from);
        });
        expect(stage.overlap, act.id).toBeGreaterThan(0);
        expect(stage.overlap, act.id).toBeLessThanOrEqual(1);
        expect(stage.depthBias, act.id).toBeGreaterThanOrEqual(0);
        expect(stage.depthBias, act.id).toBeLessThanOrEqual(1);
        expect(stage.strength, act.id).toBeGreaterThan(0);
        expect(stage.strength, act.id).toBeLessThanOrEqual(1);
        expect(stage.vignette, act.id).toBeLessThanOrEqual(0.5);
      });
    }
  });

  it('keeps camera moves ordered, in range and within what a 1,300 px photograph can stand', () => {
    for (const act of acts) {
      for (const stage of act.stages) {
        for (const frame of stage.frames) {
          const label = `${act.id} ${frame.mediaId}`;
          expect(frame.camera.length, label).toBeGreaterThan(0);
          frame.camera.forEach((key, index) => {
            expect(key.at, label).toBeGreaterThanOrEqual(0);
            expect(key.at, label).toBeLessThanOrEqual(1);
            const previous = frame.camera[index - 1];
            if (previous) expect(key.at, label).toBeGreaterThan(previous.at);
            expect(key.zoom ?? 1, label).toBeGreaterThanOrEqual(1);
            // The engine's own advice: 1.1 to 1.35 reads as walking, more shows the pixels.
            expect((key.zoom ?? 1) * (stage.drift?.zoom ?? 1), label).toBeLessThanOrEqual(1.45);
            expect(key.push ?? 0, label).toBeGreaterThanOrEqual(0);
            expect(key.push ?? 0, label).toBeLessThanOrEqual(1);
            for (const value of [key.panX, key.panY, key.lookX, key.lookY]) {
              expect(Math.abs(value ?? 0), label).toBeLessThanOrEqual(1);
            }
          });
          for (const point of [frame.focus, frame.anchor]) {
            if (!point) continue;
            expect(point.x, label).toBeGreaterThanOrEqual(0);
            expect(point.x, label).toBeLessThanOrEqual(1);
            expect(point.y, label).toBeGreaterThanOrEqual(0);
            expect(point.y, label).toBeLessThanOrEqual(1);
          }
        }
        if (stage.drift) {
          expect(stage.drift.zoom, act.id).toBeGreaterThanOrEqual(1);
          expect(stage.drift.zoom, act.id).toBeLessThanOrEqual(1.08);
          expect(stage.drift.durationMs, act.id).toBeGreaterThanOrEqual(6000);
        }
      }
    }
  });

  it('never moves the camera outside the still photograph that stands in for the canvas', () => {
    // Without WebGL (and on the lite tier for sequences) the engine moves the cover-fitted still
    // photograph itself, which holds nothing beyond its resting crop: a pan or an anchor outside
    // that crop would show a blank strip. Every move must stay inside the resting frame.
    for (const act of acts) {
      for (const stage of act.stages) {
        for (const frame of stage.frames) {
          for (const boxAspect of stageBoxAspects()) {
            for (const { rest, window } of windowsOf(stage, frame, boxAspect)) {
              const label = `${act.id} ${frame.mediaId} in a ${boxAspect.toFixed(2)} box`;
              expect(window.u, label).toBeGreaterThanOrEqual(rest.u - EPSILON);
              expect(window.v, label).toBeGreaterThanOrEqual(rest.v - EPSILON);
              expect(window.u + window.width, label).toBeLessThanOrEqual(
                rest.u + rest.width + EPSILON,
              );
              expect(window.v + window.height, label).toBeLessThanOrEqual(
                rest.v + rest.height + EPSILON,
              );
            }
          }
        }
      }
    }
  });

  it('shows only the 2016 photographs edge to edge, never a phone photograph', () => {
    for (const act of acts) {
      const ids = [
        ...act.stages.flatMap((stage) => stage.frames.map((frame) => frame.mediaId)),
        ...act.beats.flatMap((beat) => beat.still.plates.map((plate) => plate.mediaId)),
      ];
      for (const id of ids) expect(mediaOf(id).source, `${act.id} ${id}`).toBe('site-2016');
    }
  });

  it('gives every beat still photographs that the act also shows in motion', () => {
    for (const act of acts) {
      const filmed = new Set(act.stages.flatMap((stage) => stage.frames.map((f) => f.mediaId)));
      const plated = new Set<string>();
      for (const beat of act.beats) {
        expect(beat.still.plates.length, `${act.id} ${beat.scene}`).toBeGreaterThan(0);
        expect(beat.still.plates.length === 2, `${act.id} ${beat.scene}`).toBe(
          beat.still.layout === 'pair',
        );
        for (const plate of beat.still.plates) {
          expect(filmed.has(plate.mediaId), `${act.id} plate ${plate.mediaId}`).toBe(true);
          plated.add(plate.mediaId);
        }
      }
      // Nothing the film shows is missing where nothing is pinned.
      expect(Array.from(plated).sort(), act.id).toEqual(Array.from(filmed).sort());
    }
  });
});

describe('crop guards', () => {
  const guardOf = (id: string) => cropGuards.find((guard) => guard.mediaId === id);

  it('guards the photographs in which a person can be seen at an edge', () => {
    expect(guardOf('ext-wide-day')?.minLeft).toBeGreaterThanOrEqual(0.2);
    expect(guardOf('dining')?.minLeft).toBeGreaterThanOrEqual(0.13);
    for (const guard of cropGuards) expect(mediaOf(guard.mediaId).peopleVisible).toBe(true);
  });

  it('keeps the guarded strip out of the film at every screen shape and camera position', () => {
    let checked = 0;
    for (const act of acts) {
      for (const stage of act.stages) {
        for (const frame of stage.frames) {
          const guard = guardOf(frame.mediaId);
          if (!guard) continue;
          for (const boxAspect of stageBoxAspects()) {
            for (const { window } of windowsOf(stage, frame, boxAspect)) {
              // Parallax can pull in a sliver from beyond the edge of the frame.
              const reach = STAGE_LIMITS.full.shift * stage.strength * window.width;
              expect(
                window.u - reach,
                `${act.id} ${frame.mediaId} in a ${boxAspect.toFixed(2)} box`,
              ).toBeGreaterThanOrEqual(guard.minLeft);
              checked += 1;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('keeps the guarded strip out of the still plates', () => {
    let checked = 0;
    for (const act of acts) {
      for (const beat of act.beats) {
        for (const plate of beat.still.plates) {
          const guard = guardOf(plate.mediaId);
          if (!guard) continue;
          const item = mediaOf(plate.mediaId);
          const widest = stillPlateMaxAspect[beat.still.layout];
          // A plate that fills the screen can be as wide as the photograph: nothing is cropped.
          expect(Number.isFinite(widest), `${act.id} ${plate.mediaId} as a cover plate`).toBe(true);
          const visible = Math.min(1, widest / item.aspectRatio);
          const left = (1 - visible) * (plate.focus ?? item.focus).x;
          expect(left, `${act.id} ${plate.mediaId}`).toBeGreaterThanOrEqual(guard.minLeft);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('keeps the guarded strip out of the prints', () => {
    let checked = 0;
    for (const [id, binding] of Object.entries(sceneBindings)) {
      if (binding.kind !== 'reading') continue;
      for (const print of binding.prints) {
        const guard = guardOf(print.mediaId);
        if (!guard) continue;
        const item = mediaOf(print.mediaId);
        const visible = Math.min(1, printAspectRatio(print.aspect) / item.aspectRatio);
        const left = (1 - visible) * (print.focus ?? item.focus).x;
        expect(left, `${id} ${print.mediaId}`).toBeGreaterThanOrEqual(guard.minLeft);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('the homepage storyboard', () => {
  it('opens on the dusk view and dissolves into the day view (scenes 1 and 2)', () => {
    const [stage] = filmActs.arrival.stages;
    expect(stage?.frames.map((frame) => frame.mediaId)).toEqual(['ext-wide-dusk', 'ext-wide-day']);
    expect(filmActs.arrival.letterbox).not.toBeNull();
    expect(stage?.drift).not.toBeNull();
    expect(stage?.parallax).toBe(true);
    expect(filmActs.arrival.beats.map((beat) => beat.scene)).toEqual(['arrival', 'morning']);
  });

  it('walks the night path into the courtyard at dusk and then at night (scene 4)', () => {
    const frames = filmActs['night-path'].stages.flatMap((stage) =>
      stage.frames.map((frame) => frame.mediaId),
    );
    expect(frames).toEqual(['ext-path-night', 'ext-courtyard-dusk', 'ext-courtyard-night']);
    const [path] = filmActs['night-path'].stages;
    // The walk is drawn with depth on phones too, and pushes in along the depth map.
    expect(path?.webgl).toBe('motion');
    const last = path?.frames[0]?.camera.at(-1);
    expect(last?.push).toBe(1);
    expect(last?.zoom ?? 1).toBeGreaterThan(1.2);
  });

  it('closes on the villa at dusk without pinning it (scene 9)', () => {
    expect(filmActs.enquire.length).toEqual({ full: 1, lite: 1 });
    expect(filmActs.enquire.stages[0]?.frames[0]?.mediaId).toBe('ext-villa-dusk');
  });

  it('alternates night and day so the page breathes', () => {
    const surfaces = homeScenes.map((scene) => {
      const binding = sceneBindings[scene.id as HomeSceneId];
      return binding.kind === 'film' ? 'night' : binding.surface;
    });
    expect(surfaces).toEqual([
      'night',
      'night',
      'day',
      'night',
      'night',
      'day',
      'night',
      'day',
      'night',
    ]);
  });
});
