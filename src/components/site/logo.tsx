import clsx from 'clsx';
import { site } from '@/content/site';
import {
  LEAF_PATHS,
  ROOF_PATH,
  ROOF_STROKE_WIDTH,
  STEM_PATH,
  STEM_STROKE_WIDTH,
} from './logo-paths';

export type LogoVariant = 'full' | 'mark';

export interface LogoProps {
  /** full: the mark with the name beside it. mark: the roof and sprig alone, for small spaces. */
  variant?: LogoVariant;
  /**
   * The accessible name. Inside a link, say where the link goes ("Siri Homestay,
   * home"): the logo then names the link. Pass "" when the text beside the logo
   * already names the homestay, so it is not read twice.
   */
  label?: string;
  /** Sets the size, by height: "h-10". The width follows. */
  className?: string;
}

/**
 * The Siri Homestay logo, redrawn from the 2016 original: one roof line with the
 * upturned eave, a leaf sprig beneath it, "Siri" in Fraunces and "Homestay" in
 * spaced Manrope capitals. The roof and the name take the text colour; the sprig
 * and "Homestay" take the surface's logo accent.
 */
export function Logo({ variant = 'full', label = site.name, className }: LogoProps) {
  const full = variant === 'full';
  return (
    <svg
      className={clsx('site-logo', className)}
      viewBox={full ? '0 0 130 48' : '0 0 48 48'}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <path
        d={ROOF_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={ROOF_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g className="site-logo__accent">
        <path
          d={STEM_PATH}
          fill="none"
          stroke="currentColor"
          strokeWidth={STEM_STROKE_WIDTH}
          strokeLinecap="round"
        />
        {LEAF_PATHS.map((leaf) => (
          <path key={leaf} d={leaf} fill="currentColor" />
        ))}
      </g>
      {full ? (
        <>
          {/* textLength pins the width, so the lockup holds while the fonts are still loading. */}
          <text
            className="site-logo__name"
            x="58"
            y="29.5"
            textLength="47.7"
            lengthAdjust="spacingAndGlyphs"
          >
            Siri
          </text>
          <text
            className="site-logo__descriptor"
            x="59.5"
            y="43"
            textLength="68"
            lengthAdjust="spacing"
          >
            HOMESTAY
          </text>
        </>
      ) : null}
    </svg>
  );
}
