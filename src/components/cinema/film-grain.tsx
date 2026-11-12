import clsx from 'clsx';
import type { CSSProperties } from 'react';
import styles from './cinema.module.css';

export interface FilmGrainProps {
  /** Opacity of the grain, 0 to 1. Default 0.1. */
  strength?: number;
  /** Cover the whole viewport (fixed) instead of the nearest positioned ancestor. */
  fixed?: boolean;
  className?: string;
}

/**
 * A layer of film grain over a scene: one small tile of static noise, repeated, and jogged about
 * a few times a second on the full tier. It costs one composited layer and no script. Hidden on
 * the `still` tier and with reduced motion.
 */
export function FilmGrain({ strength = 0.1, fixed = false, className }: FilmGrainProps) {
  const style: CSSProperties & Record<'--grain', number> = { '--grain': strength };
  return (
    <div
      aria-hidden="true"
      className={clsx(styles.grain, fixed && styles.grainFixed, className)}
      style={style}
    />
  );
}
