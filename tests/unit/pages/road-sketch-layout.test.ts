import { describe, expect, it } from 'vitest';
import {
  SKETCH_VARIANTS,
  labelCollisions,
  labelsOverRoads,
  layoutSketch,
  wrapLabel,
  type SketchLayout,
  type SketchVariantName,
} from '@/components/content/road-sketch-layout';
import { roadSketch } from '@/content/location';

const VARIANTS: SketchVariantName[] = ['wide', 'compact'];

/**
 * The narrowest each variant is drawn, in CSS pixels. The wide drawing appears from a
 * 544 px window (a 494 px column) and is narrowest in the two-column opening of the
 * location page at 1024 px (485 px). The compact drawing spans a phone's whole window
 * (the `bleed` option), and the site supports windows down to 320 px.
 */
const NARROWEST_WIDTH: Record<SketchVariantName, number> = { wide: 480, compact: 320 };

function layout(name: SketchVariantName): SketchLayout {
  return layoutSketch(roadSketch, SKETCH_VARIANTS[name]);
}

describe('wrapLabel', () => {
  it('leaves a label that fits on one line', () => {
    expect(wrapLabel('KSRTC bus stand', 16)).toEqual(['KSRTC bus stand']);
    expect(wrapLabel('Kaduru', 4)).toEqual(['Kaduru']);
  });

  it('uses the fewest lines and then the most even split', () => {
    expect(wrapLabel('Mallanduru Circle', 16)).toEqual(['Mallanduru', 'Circle']);
    expect(wrapLabel('Bhadra Wildlife Sanctuary', 16)).toEqual(['Bhadra Wildlife', 'Sanctuary']);
    expect(wrapLabel('Bhadra Wildlife Sanctuary', 8)).toEqual(['Bhadra', 'Wildlife', 'Sanctuary']);
  });

  it('prefers the shorter first line when two splits are equally even', () => {
    expect(wrapLabel('KSRTC bus stand', 9)).toEqual(['KSRTC', 'bus stand']);
  });

  it('never breaks a word, even one longer than the limit', () => {
    expect(wrapLabel('Thoranamavu', 8)).toEqual(['Thoranamavu']);
    expect(wrapLabel('KSRTC bus stand', 8)).toEqual(['KSRTC', 'bus', 'stand']);
  });
});

describe.each(VARIANTS)('the %s road sketch', (name) => {
  const sketch = layout(name);
  const { variant, viewBox } = sketch;

  it('draws every road of the content through its own nodes, in order', () => {
    expect(sketch.roads.map((road) => road.id)).toEqual(roadSketch.roads.map((road) => road.id));
    for (const road of roadSketch.roads) {
      const drawn = sketch.roads.find((candidate) => candidate.id === road.id);
      expect(drawn?.points).toHaveLength(road.nodeIds.length);
      road.nodeIds.forEach((id, index) => {
        const node = roadSketch.nodes.find((candidate) => candidate.id === id);
        expect(drawn?.points[index]?.x).toBeCloseTo((node?.x ?? NaN) * variant.scaleX, 5);
        expect(drawn?.points[index]?.y).toBeCloseTo((node?.y ?? NaN) * variant.scaleY, 5);
      });
      expect(drawn?.d.startsWith('M')).toBe(true);
    }
  });

  it('keeps the layout of the homestay graphic: stretching never reorders the nodes', () => {
    expect(variant.scaleX).toBeGreaterThan(0);
    expect(variant.scaleY).toBeGreaterThan(0);
  });

  it('marks the homestay, the two junctions and the bus stand, and nothing else', () => {
    expect(sketch.markers.map((marker) => `${marker.kind}:${marker.id}`).sort()).toEqual([
      'circle:joladal-circle',
      'circle:mallanduru-circle',
      'homestay:homestay',
      'landmark:ksrtc-bus-stand',
    ]);
    expect(sketch.pin).not.toBeNull();
  });

  it('ends every road that carries on with an arrowhead pointing away from the sketch', () => {
    const ends = roadSketch.nodes.filter((node) => node.kind === 'road-end');
    expect(sketch.arrows.map((arrow) => arrow.id).sort()).toEqual(ends.map((end) => end.id).sort());
    for (const arrow of sketch.arrows) {
      const end = roadSketch.nodes.find((node) => node.id === arrow.id);
      const road = roadSketch.roads.find((candidate) => candidate.nodeIds.at(-1) === arrow.id);
      const before = roadSketch.nodes.find((node) => node.id === road?.nodeIds.at(-2));
      expect(end && before).toBeTruthy();
      if (!end || !before) continue;
      const tip = arrow.points[1];
      // The tip lies beyond the end of the road, on the far side from the node before it.
      const along =
        (tip.x - end.x * variant.scaleX) * (end.x - before.x) * variant.scaleX +
        (tip.y - end.y * variant.scaleY) * (end.y - before.y) * variant.scaleY;
      expect(along).toBeGreaterThan(0);
    }
  });

  it('labels every named node and names each road once', () => {
    const named = roadSketch.nodes.filter((node) => node.label !== null);
    for (const node of named) {
      expect(
        sketch.labels.some((label) => label.id === node.id),
        node.id,
      ).toBe(true);
    }
    const roadNames = [...new Set(roadSketch.roads.flatMap((road) => road.name ?? []))];
    expect(
      sketch.labels.filter((label) => label.role === 'road').map((label) => label.lines.join(' ')),
    ).toEqual(roadNames);
  });

  it('prints the words of the content and no others', () => {
    for (const label of sketch.labels) {
      const text = label.lines.join(' ');
      const node = roadSketch.nodes.find((candidate) => candidate.id === label.id);
      if (label.role === 'road') {
        expect(roadSketch.roads.some((road) => road.name === text)).toBe(true);
      } else if (label.role === 'towards' && !variant.showTowardsWord) {
        const road = roadSketch.roads.find((candidate) => candidate.nodeIds.at(-1) === label.id);
        expect(text).toBe(road?.towards);
        expect(node?.label).toBe(`Towards ${text}`);
      } else {
        expect(text).toBe(node?.label);
      }
    }
  });

  it('gives "Towards" a line to itself where it is printed, as the graphic does', () => {
    const towards = sketch.labels.filter((label) => label.role === 'towards');
    expect(towards).toHaveLength(6);
    for (const label of towards) {
      expect(label.lines[0] === 'Towards').toBe(variant.showTowardsWord);
    }
  });

  it('keeps every label clear of every other label', () => {
    expect(labelCollisions(sketch, variant.fontSize * 0.25)).toEqual([]);
  });

  it('keeps every label off the roads', () => {
    expect(labelsOverRoads(sketch)).toEqual([]);
  });

  it('frames the whole drawing: nothing reaches the edge', () => {
    for (const label of sketch.labels) {
      expect(label.box.x, label.id).toBeGreaterThanOrEqual(viewBox.x + variant.padding - 0.01);
      expect(label.box.y, label.id).toBeGreaterThanOrEqual(viewBox.y + variant.padding - 0.01);
      expect(label.box.x + label.box.width, label.id).toBeLessThanOrEqual(
        viewBox.x + viewBox.width - variant.padding + 0.01,
      );
      expect(label.box.y + label.box.height, label.id).toBeLessThanOrEqual(
        viewBox.y + viewBox.height - variant.padding + 0.01,
      );
    }
    for (const point of [
      ...sketch.roads.flatMap((road) => road.points),
      ...sketch.arrows.flatMap((arrow) => arrow.points),
    ]) {
      expect(point.x).toBeGreaterThan(viewBox.x);
      expect(point.x).toBeLessThan(viewBox.x + viewBox.width);
      expect(point.y).toBeGreaterThan(viewBox.y);
      expect(point.y).toBeLessThan(viewBox.y + viewBox.height);
    }
  });

  it('sets its labels at 12 px or more at the narrowest width it is drawn', () => {
    const pixelsPerUnit = NARROWEST_WIDTH[name] / viewBox.width;
    for (const label of sketch.labels) {
      expect(label.fontSize * pixelsPerUnit, label.id).toBeGreaterThanOrEqual(12);
    }
  });

  it('turns only the name of the vertical road', () => {
    const turned = sketch.labels.filter((label) => label.rotate !== 0);
    expect(turned.map((label) => label.lines.join(' '))).toEqual(['IG Road']);
  });
});

describe('the two variants', () => {
  it('hold the same roads, markers and arrowheads', () => {
    const wide = layout('wide');
    const compact = layout('compact');
    expect(compact.roads.map((road) => road.id)).toEqual(wide.roads.map((road) => road.id));
    expect(compact.markers.map((marker) => marker.id)).toEqual(
      wide.markers.map((marker) => marker.id),
    );
    expect(compact.arrows.map((arrow) => arrow.id)).toEqual(wide.arrows.map((arrow) => arrow.id));
    expect(compact.labels.map((label) => label.id)).toEqual(wide.labels.map((label) => label.id));
  });

  it('differ in type size: the compact drawing is the one with the larger letters', () => {
    expect(SKETCH_VARIANTS.compact.fontSize).toBeGreaterThan(SKETCH_VARIANTS.wide.fontSize);
  });
});
