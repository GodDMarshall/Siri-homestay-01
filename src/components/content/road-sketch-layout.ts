// Geometry of the road sketch: turns the nodes and roads of src/content/location.ts
// into lines, markers and label positions for one drawing. Pure, so the layout can
// be tested without a browser.
//
// The sketch is a schematic. The homestay's own graphic has no scale, so stretching
// an axis changes nothing that the graphic states: the roads keep their names, their
// junctions and their order. The compact variant uses that freedom to keep the labels
// readable on a phone.
import type {
  RoadSketch,
  SketchLabelSide,
  SketchNode,
  SketchNodeId,
  SketchNodeKind,
  SketchRoad,
} from '@/content/location';

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SketchVariantName = 'wide' | 'compact';

export interface SketchVariant {
  name: SketchVariantName;
  /** Size of the label type, in sketch units (the content's box is 100 units across). */
  fontSize: number;
  /** Line height of a label, as a multiple of its font size. */
  lineHeight: number;
  /** The longest line of a label, in characters, before it wraps. A single word never breaks. */
  maxChars: number;
  /** Stretch of each axis. The sketch has no scale to distort. */
  scaleX: number;
  scaleY: number;
  /** Thickness of a road. */
  roadWidth: number;
  /**
   * Whether a road end prints the content's whole label ("Towards Kaduru") or only
   * the place, leaving "towards" to the arrowhead and the key under the drawing.
   */
  showTowardsWord: boolean;
  /** Height of the pin that carries the homestay's name, in lines of label type. */
  pinRise: number;
  /** Size of a road's name against the other labels. Names are set in italics, as on a printed map. */
  roadNameScale: number;
  /** Clear space kept around the drawing. */
  padding: number;
  /** A label that must sit somewhere other than in the homestay's graphic to stay clear. */
  sideOverrides?: Partial<Record<SketchNodeId, SketchLabelSide>>;
}

/**
 * `wide` is drawn where the sketch is at least about 490 px across, `compact` below
 * that: its type is twice as large against the roads, so the labels stay at 12 px or
 * more on a 320 px phone. The numbers were tuned by eye and are held in place by
 * tests/unit/pages/road-sketch-layout.test.ts: no label may touch another label, a
 * road or the edge of the drawing.
 */
export const SKETCH_VARIANTS: Record<SketchVariantName, SketchVariant> = {
  wide: {
    name: 'wide',
    fontSize: 2.65,
    lineHeight: 1.2,
    maxChars: 16,
    scaleX: 1,
    scaleY: 1.15,
    roadWidth: 2.4,
    showTowardsWord: true,
    pinRise: 2.1,
    roadNameScale: 1,
    padding: 2.5,
  },
  compact: {
    name: 'compact',
    fontSize: 5,
    lineHeight: 1.12,
    maxChars: 8,
    scaleX: 1,
    scaleY: 1.9,
    roadWidth: 2.6,
    showTowardsWord: false,
    pinRise: 3,
    roadNameScale: 0.94,
    padding: 3,
  },
};

/** Estimated width of one character, as a fraction of the font size. Deliberately generous. */
const CHAR_WIDTH = { sans: 0.6, name: 0.58, italic: 0.5 } as const;

/** The homestay's name is set a little larger than the other labels. */
const NAME_SCALE = 1.18;

export type LabelRole = 'homestay' | 'place' | 'towards' | 'road';

export interface SketchLabel {
  id: string;
  role: LabelRole;
  lines: string[];
  anchor: 'start' | 'middle' | 'end';
  /** Where the text is anchored, and the baseline of its first line. */
  x: number;
  y: number;
  fontSize: number;
  /** Distance between baselines. */
  lineAdvance: number;
  /** Degrees, about `pivot`. Only the name of a vertical road is turned. */
  rotate: number;
  pivot: Point;
  /** The space the text is expected to take, for the frame and for the tests. */
  box: Box;
}

export interface SketchRoadPath {
  id: string;
  name: string | null;
  points: Point[];
  /** The same points as an SVG path. */
  d: string;
}

export interface SketchMarker extends Point {
  id: SketchNodeId;
  kind: Exclude<SketchNodeKind, 'fork' | 'road-end'>;
  radius: number;
}

export interface SketchArrow {
  id: SketchNodeId;
  /** Three corners of the arrowhead that closes a road which carries on. */
  points: [Point, Point, Point];
  d: string;
}

export interface SketchPin {
  /** The stem that rises from the homestay's marker to its name. */
  from: Point;
  to: Point;
}

export interface SketchLayout {
  variant: SketchVariant;
  viewBox: Box;
  roads: SketchRoadPath[];
  markers: SketchMarker[];
  arrows: SketchArrow[];
  pin: SketchPin | null;
  labels: SketchLabel[];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function toPath(points: readonly Point[], close = false): string {
  const commands = points.map(
    (point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`,
  );
  return close ? `${commands.join(' ')} Z` : commands.join(' ');
}

/**
 * Breaks a label into the fewest lines of at most `maxChars` characters, and among
 * those picks the most even split (the shortest longest line; then the shorter first
 * line). A word longer than the limit keeps a line to itself.
 */
export function wrapLabel(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words;

  let best: string[] | null = null;
  let bestScore: [number, number, number] | null = null;

  // Every way of cutting the words into consecutive lines: one bit per gap.
  const gaps = words.length - 1;
  for (let mask = 0; mask < 1 << gaps; mask += 1) {
    const lines: string[] = [];
    let current = words[0] ?? '';
    for (let gap = 0; gap < gaps; gap += 1) {
      const word = words[gap + 1] ?? '';
      if (mask & (1 << gap)) {
        lines.push(current);
        current = word;
      } else {
        current = `${current} ${word}`;
      }
    }
    lines.push(current);

    const fits = lines.every((line) => line.length <= maxChars || !line.includes(' '));
    if (!fits) continue;
    const longest = Math.max(...lines.map((line) => line.length));
    const score: [number, number, number] = [lines.length, longest, lines[0]?.length ?? 0];
    if (
      !bestScore ||
      score[0] < bestScore[0] ||
      (score[0] === bestScore[0] && score[1] < bestScore[1]) ||
      (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] < bestScore[2])
    ) {
      best = lines;
      bestScore = score;
    }
  }
  return best ?? words;
}

function textWidth(lines: readonly string[], fontSize: number, charWidth: number): number {
  return Math.max(...lines.map((line) => line.length)) * fontSize * charWidth;
}

/** The baseline of a label's first line, given the top of its box. */
function firstBaseline(top: number, fontSize: number, lineAdvance: number): number {
  return top + (lineAdvance - fontSize) / 2 + fontSize * 0.8;
}

interface Placement {
  box: Box;
  anchor: SketchLabel['anchor'];
  x: number;
}

/** Puts a box of the given size beside a point, on the side the homestay's graphic uses. */
function place(
  point: Point,
  side: SketchLabelSide,
  width: number,
  height: number,
  gap: number,
  hang: number,
): Placement {
  const centredX = point.x - width / 2;
  const centredY = point.y - height / 2;
  switch (side) {
    case 'above':
      return {
        box: { x: centredX, y: point.y - gap - height, width, height },
        anchor: 'middle',
        x: point.x,
      };
    case 'below':
      return {
        box: { x: centredX, y: point.y + gap, width, height },
        anchor: 'middle',
        x: point.x,
      };
    case 'left':
      return {
        box: { x: point.x - gap - width, y: centredY, width, height },
        anchor: 'end',
        x: point.x - gap,
      };
    case 'right':
      return {
        box: { x: point.x + gap, y: centredY, width, height },
        anchor: 'start',
        x: point.x + gap,
      };
    case 'above-left':
      return {
        box: { x: point.x + hang - width, y: point.y - gap - height, width, height },
        anchor: 'end',
        x: point.x + hang,
      };
    case 'above-right':
      return {
        box: { x: point.x - hang, y: point.y - gap - height, width, height },
        anchor: 'start',
        x: point.x - hang,
      };
    case 'below-left':
      return {
        box: { x: point.x + hang - width, y: point.y + gap, width, height },
        anchor: 'end',
        x: point.x + hang,
      };
    case 'below-right':
      return {
        box: { x: point.x - hang, y: point.y + gap, width, height },
        anchor: 'start',
        x: point.x - hang,
      };
  }
}

function unit(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
}

function union(boxes: readonly Box[]): Box {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The node a road end is joined to, and the road that carries it. */
function roadEndNeighbour(
  roads: readonly SketchRoad[],
  id: SketchNodeId,
): { road: SketchRoad; neighbour: SketchNodeId } | null {
  for (const road of roads) {
    const last = road.nodeIds.length - 1;
    if (road.nodeIds[last] === id && last > 0) {
      const neighbour = road.nodeIds[last - 1];
      if (neighbour) return { road, neighbour };
    }
    if (road.nodeIds[0] === id && last > 0) {
      const neighbour = road.nodeIds[1];
      if (neighbour) return { road, neighbour };
    }
  }
  return null;
}

/** The longest straight stretch among the roads that share a name: where the name is written. */
function longestStretch(
  roads: readonly SketchRoadPath[],
  name: string,
): { from: Point; to: Point } | null {
  let best: { from: Point; to: Point; length: number } | null = null;
  for (const road of roads) {
    if (road.name !== name) continue;
    for (let index = 1; index < road.points.length; index += 1) {
      const from = road.points[index - 1];
      const to = road.points[index];
      if (!from || !to) continue;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (!best || length > best.length) best = { from, to, length };
    }
  }
  return best;
}

/** Lays out the whole sketch for one variant. */
export function layoutSketch(sketch: RoadSketch, variant: SketchVariant): SketchLayout {
  const { fontSize, roadWidth } = variant;
  const lineAdvance = fontSize * variant.lineHeight;
  const half = roadWidth / 2;

  const position = (node: SketchNode): Point => ({
    x: node.x * variant.scaleX,
    y: node.y * variant.scaleY,
  });
  const positions = new Map<SketchNodeId, Point>(
    sketch.nodes.map((node) => [node.id, position(node)]),
  );

  const roads: SketchRoadPath[] = sketch.roads.map((road) => {
    const points = road.nodeIds.flatMap((id) => {
      const point = positions.get(id);
      return point ? [point] : [];
    });
    return { id: road.id, name: road.name, points, d: toPath(points) };
  });

  const ringRadius = roadWidth * 0.82;
  const dotRadius = roadWidth * 0.62;
  const landmarkRadius = roadWidth * 0.42;
  const arrowLength = roadWidth * 1.15;
  const arrowHalf = roadWidth * 0.95;

  const markers: SketchMarker[] = [];
  const arrows: SketchArrow[] = [];
  const labels: SketchLabel[] = [];
  let pin: SketchPin | null = null;

  for (const node of sketch.nodes) {
    const point = positions.get(node.id);
    if (!point) continue;
    const side = variant.sideOverrides?.[node.id] ?? node.labelSide;

    if (node.kind === 'homestay') {
      markers.push({ id: node.id, kind: node.kind, radius: dotRadius, ...point });
      if (!node.label) continue;
      // The name stands on a pin above the marker, clear of the junction's own label.
      const nameSize = fontSize * NAME_SCALE;
      const lines = [node.label];
      const width = textWidth(lines, nameSize, CHAR_WIDTH.name);
      const height = nameSize * variant.lineHeight;
      const pinTop = point.y - half - lineAdvance * variant.pinRise;
      const top = pinTop - 0.6 - height;
      pin = { from: { x: point.x, y: point.y - dotRadius }, to: { x: point.x, y: pinTop } };
      labels.push({
        id: node.id,
        role: 'homestay',
        lines,
        anchor: 'middle',
        x: point.x,
        y: firstBaseline(top, nameSize, height),
        fontSize: nameSize,
        lineAdvance: height,
        rotate: 0,
        pivot: point,
        box: { x: point.x - width / 2, y: top, width, height },
      });
      continue;
    }

    if (node.kind === 'circle' || node.kind === 'landmark') {
      const radius = node.kind === 'circle' ? ringRadius : landmarkRadius;
      markers.push({ id: node.id, kind: node.kind, radius, ...point });
      if (!node.label) continue;
      const lines = wrapLabel(node.label, variant.maxChars);
      const width = textWidth(lines, fontSize, CHAR_WIDTH.sans);
      const height = lines.length * lineAdvance;
      const gap = radius + fontSize * 0.45;
      const placed = place(point, side, width, height, gap, -radius * 0.9);
      labels.push({
        id: node.id,
        role: 'place',
        lines,
        anchor: placed.anchor,
        x: placed.x,
        y: firstBaseline(placed.box.y, fontSize, lineAdvance),
        fontSize,
        lineAdvance,
        rotate: 0,
        pivot: point,
        box: placed.box,
      });
      continue;
    }

    if (node.kind === 'road-end') {
      const joined = roadEndNeighbour(sketch.roads, node.id);
      const neighbour = joined ? positions.get(joined.neighbour) : undefined;
      if (joined && neighbour) {
        const direction = unit(neighbour, point);
        const normal = { x: -direction.y, y: direction.x };
        const corners: [Point, Point, Point] = [
          { x: point.x + normal.x * arrowHalf, y: point.y + normal.y * arrowHalf },
          { x: point.x + direction.x * arrowLength, y: point.y + direction.y * arrowLength },
          { x: point.x - normal.x * arrowHalf, y: point.y - normal.y * arrowHalf },
        ];
        arrows.push({ id: node.id, points: corners, d: toPath(corners, true) });
      }
      if (!node.label) continue;
      const [lead = '', ...rest] = node.label.split(' ');
      const destination = joined?.road.towards ?? rest.join(' ');
      // In the homestay's graphic "Towards" always has a line to itself.
      const lines = variant.showTowardsWord
        ? [lead, ...wrapLabel(rest.join(' '), variant.maxChars)]
        : wrapLabel(destination, variant.maxChars);
      const width = textWidth(lines, fontSize, CHAR_WIDTH.sans);
      const height = lines.length * lineAdvance;
      const gap = arrowLength + fontSize * 0.4;
      // A label that hangs under a road end reaches back along the road, as in the graphic.
      const hang = 7 * variant.scaleX;
      const placed = place(point, side, width, height, gap, hang);
      labels.push({
        id: node.id,
        role: 'towards',
        lines,
        anchor: placed.anchor,
        x: placed.x,
        y: firstBaseline(placed.box.y, fontSize, lineAdvance),
        fontSize,
        lineAdvance,
        rotate: 0,
        pivot: point,
        box: placed.box,
      });
    }
  }

  // Road names, once per name, beside the longest straight stretch of that road.
  const roadNameSize = fontSize * variant.roadNameScale;
  const roadNames = [...new Set(roads.flatMap((road) => (road.name ? [road.name] : [])))];
  for (const name of roadNames) {
    const stretch = longestStretch(roads, name);
    if (!stretch) continue;
    const lines = [name];
    const width = textWidth(lines, roadNameSize, CHAR_WIDTH.italic);
    const height = roadNameSize * 1.1;
    const middle = {
      x: (stretch.from.x + stretch.to.x) / 2,
      y: (stretch.from.y + stretch.to.y) / 2,
    };
    const vertical =
      Math.abs(stretch.to.y - stretch.from.y) > Math.abs(stretch.to.x - stretch.from.x);
    const clear = half + roadNameSize * 0.32;
    if (vertical) {
      // Written along the road and read from below, on the side away from the branch roads.
      const centre = { x: middle.x - clear - height / 2, y: middle.y };
      labels.push({
        id: `road-${name}`,
        role: 'road',
        lines,
        anchor: 'middle',
        x: centre.x,
        y: centre.y + roadNameSize * 0.32,
        fontSize: roadNameSize,
        lineAdvance: height,
        rotate: -90,
        pivot: centre,
        box: { x: centre.x - height / 2, y: centre.y - width / 2, width: height, height: width },
      });
    } else {
      const top = middle.y + clear;
      labels.push({
        id: `road-${name}`,
        role: 'road',
        lines,
        anchor: 'middle',
        x: middle.x,
        y: firstBaseline(top, roadNameSize, height),
        fontSize: roadNameSize,
        lineAdvance: height,
        rotate: 0,
        pivot: middle,
        box: { x: middle.x - width / 2, y: top, width, height },
      });
    }
  }

  const extents: Box[] = [
    ...labels.map((label) => label.box),
    ...roads.flatMap((road) =>
      road.points.map((point) => ({
        x: point.x - half,
        y: point.y - half,
        width: roadWidth,
        height: roadWidth,
      })),
    ),
    ...arrows.flatMap((arrow) =>
      arrow.points.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })),
    ),
    ...markers.map((marker) => ({
      x: marker.x - marker.radius,
      y: marker.y - marker.radius,
      width: marker.radius * 2,
      height: marker.radius * 2,
    })),
  ];
  const content = union(extents);
  const viewBox: Box = {
    x: round(content.x - variant.padding),
    y: round(content.y - variant.padding),
    width: round(content.width + variant.padding * 2),
    height: round(content.height + variant.padding * 2),
  };

  return { variant, viewBox, roads, markers, arrows, pin, labels };
}

function overlap(a: Box, b: Box, margin: number): boolean {
  return (
    a.x < b.x + b.width + margin &&
    b.x < a.x + a.width + margin &&
    a.y < b.y + b.height + margin &&
    b.y < a.y + a.height + margin
  );
}

/** Pairs of labels whose boxes come closer than `margin`. An empty list means the labels are clear. */
export function labelCollisions(layout: SketchLayout, margin = 0): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  layout.labels.forEach((first, index) => {
    for (const second of layout.labels.slice(index + 1)) {
      if (overlap(first.box, second.box, margin)) pairs.push([first.id, second.id]);
    }
  });
  return pairs;
}

function segmentCrossesBox(from: Point, to: Point, box: Box): boolean {
  // Sample the segment: the boxes are far larger than the step, so nothing slips between samples.
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(length / 0.25));
  for (let step = 0; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps;
    const y = from.y + ((to.y - from.y) * step) / steps;
    if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) return true;
  }
  return false;
}

/** Labels that a road runs through, as "label over road". An empty list means every label is clear. */
export function labelsOverRoads(layout: SketchLayout): string[] {
  const half = layout.variant.roadWidth / 2;
  const hits: string[] = [];
  for (const label of layout.labels) {
    const grown: Box = {
      x: label.box.x - half,
      y: label.box.y - half,
      width: label.box.width + half * 2,
      height: label.box.height + half * 2,
    };
    for (const road of layout.roads) {
      for (let index = 1; index < road.points.length; index += 1) {
        const from = road.points[index - 1];
        const to = road.points[index];
        if (from && to && segmentCrossesBox(from, to, grown)) {
          hits.push(`${label.id} over ${road.id}`);
        }
      }
    }
  }
  return [...new Set(hits)];
}
