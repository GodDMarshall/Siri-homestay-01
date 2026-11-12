import clsx from 'clsx';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import styles from './cinema.module.css';

export interface HotspotProps {
  /** Position on the photograph, as fractions of its width and height from the top-left corner. */
  x: number;
  y: number;
  /** What happens here, e.g. "Walk to the villas". Always the accessible name; shown on hover and focus, and always on touch screens. */
  label: string;
  /** Makes the hotspot a link. */
  href?: string;
  /** Makes the hotspot a button (only from a client component). Ignored when `href` is given. */
  onSelect?: () => void;
  /**
   * How near the thing under the hotspot is, 0 (far) to 1 (near): the grey level of the depth map
   * at that point. The hotspot then slides with the parallax as that thing does. Default: the
   * stage's focal depth, which does not move.
   */
  depth?: number;
  /** Side of the dot the label opens on. Default "right". */
  side?: 'right' | 'left';
  className?: string;
}

type HotspotStyle = CSSProperties & Record<'--x' | '--y', number> & { '--d'?: number };

/**
 * A labelled point on the photograph of a `DepthStage` (pass it as a child of the stage). It
 * follows the photograph's crop at every screen shape using CSS alone. The target is at least
 * 44 px across.
 */
export function Hotspot({
  x,
  y,
  label,
  href,
  onSelect,
  depth,
  side = 'right',
  className,
}: HotspotProps) {
  const style: HotspotStyle = { '--x': x, '--y': y };
  if (depth !== undefined) style['--d'] = depth;
  const classes = clsx(styles.hotspot, side === 'left' && styles.hotspotLeft, className);
  const content = (
    <>
      <span className={styles.hotspotDot} aria-hidden="true" />
      <span className={styles.hotspotLabel}>{label}</span>
    </>
  );
  if (href) {
    return (
      <Link href={href} className={classes} style={style}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} style={style} onClick={onSelect}>
      {content}
    </button>
  );
}
