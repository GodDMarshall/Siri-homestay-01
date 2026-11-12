import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { Badge } from '@/components/ui/badge';
import { roadSketch, type RoadSketch as RoadSketchData } from '@/content/location';
import {
  SKETCH_VARIANTS,
  layoutSketch,
  type LabelRole,
  type SketchLayout,
} from './road-sketch-layout';
import styles from './road-sketch.module.css';

/** The label the drawing always carries: it is a schematic, and says so. */
export const SKETCH_NOTE = 'Sketch, not to scale';

const LABEL_CLASS: Record<LabelRole, string | undefined> = {
  homestay: styles.name,
  place: styles.place,
  towards: styles.towards,
  road: styles.roadName,
};

interface DrawingProps {
  layout: SketchLayout;
  title: string;
  summary: string;
  className?: string;
}

function Drawing({ layout, title, summary, className }: DrawingProps) {
  const titleId = useId();
  const summaryId = useId();
  const { viewBox, variant } = layout;

  return (
    <svg
      className={clsx(styles.drawing, className)}
      viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
      role="img"
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      focusable="false"
    >
      <title id={titleId}>{title}</title>
      <desc id={summaryId}>{summary}</desc>
      <g className={styles.roads} strokeWidth={variant.roadWidth}>
        {layout.roads.map((road) => (
          <path key={road.id} d={road.d} />
        ))}
      </g>
      <g className={styles.arrows}>
        {layout.arrows.map((arrow) => (
          <path key={arrow.id} d={arrow.d} />
        ))}
      </g>
      {layout.pin ? (
        <line
          className={styles.pin}
          x1={layout.pin.from.x}
          y1={layout.pin.from.y}
          x2={layout.pin.to.x}
          y2={layout.pin.to.y}
          strokeWidth={variant.roadWidth * 0.22}
        />
      ) : null}
      {layout.markers.map((marker) => (
        <circle
          key={marker.id}
          className={styles[marker.kind]}
          cx={marker.x}
          cy={marker.y}
          r={marker.radius}
          strokeWidth={variant.roadWidth * (marker.kind === 'circle' ? 0.34 : 0.24)}
        />
      ))}
      {layout.labels.map((label) => (
        <text
          key={label.id}
          className={LABEL_CLASS[label.role]}
          x={label.x}
          y={label.y}
          fontSize={label.fontSize}
          textAnchor={label.anchor}
          transform={
            label.rotate
              ? `rotate(${label.rotate} ${label.pivot.x} ${label.pivot.y})`
              : undefined
          }
        >
          {label.lines.map((line, index) => (
            <tspan key={`${index}-${line}`} x={label.x} dy={index === 0 ? 0 : label.lineAdvance}>
              {line}
            </tspan>
          ))}
        </text>
      ))}
    </svg>
  );
}

export interface RoadSketchProps {
  /** Defaults to the sketch in src/content/location.ts. */
  sketch?: RoadSketchData;
  /**
   * On a phone, let the drawing run to both edges of the window. Its container must
   * then be a `shell`, whose gutter the drawing spans.
   */
  bleed?: boolean;
  className?: string;
}

/**
 * The homestay's location graphic redrawn as a schematic: named roads and junctions,
 * no scale, no compass, no distances. Two drawings are laid out from the same data,
 * one for a phone-sized column and one for anything wider; the stylesheet shows the
 * one that fits. Its text alternative is the sketch's summary, and the roads are also
 * listed in words under the drawing.
 */
export function RoadSketch({ sketch = roadSketch, bleed = false, className }: RoadSketchProps) {
  const title = `${sketch.title}. ${SKETCH_NOTE}.`;
  const wide = layoutSketch(sketch, SKETCH_VARIANTS.wide);
  const compact = layoutSketch(sketch, SKETCH_VARIANTS.compact);

  return (
    <div className={clsx(styles.sketch, bleed && styles.bleed, 'surface-day', className)}>
      <figure className={styles.figure}>
        <div className={styles.head}>
          <p className={styles.kicker}>Road sketch</p>
          <Badge>{SKETCH_NOTE}</Badge>
        </div>
        <Drawing layout={wide} title={title} summary={sketch.summary} className={styles.wide} />
        <Drawing
          layout={compact}
          title={title}
          summary={sketch.summary}
          className={styles.compact}
        />
        <figcaption className={styles.caption}>
          <p>{sketch.caption}</p>
          <p className={styles.key}>
            <svg viewBox="0 0 22 10" aria-hidden="true" focusable="false">
              <path d="M0 3.4h14V0l8 5-8 5V6.6H0z" />
            </svg>
            An arrowhead marks a road that carries on towards the place named.
          </p>
        </figcaption>
      </figure>
      <details className={styles.words}>
        <summary>
          <ChevronDown aria-hidden="true" />
          Read the sketch in words
        </summary>
        <ul>
          {sketch.roads.map((road) => (
            <li key={road.id}>{road.description}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
