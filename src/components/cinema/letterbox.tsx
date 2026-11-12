import clsx from 'clsx';
import type { CSSProperties } from 'react';
import styles from './cinema.module.css';

export interface LetterboxProps {
  /** Share of the stage height each bar keeps once open, 0 to 0.2. Default 0 (bars leave). */
  rest?: number;
  /** Wait before the bars start to open, in ms. Default 300. */
  delayMs?: number;
  /** How long they take to open, in ms. Default 1800. */
  durationMs?: number;
  className?: string;
}

/**
 * Two dark bars that start closed over the stage and open onto the picture: the first thing a
 * visitor sees on the homepage. A CSS animation, so it plays without script; absent on the
 * `still` tier and with reduced motion, where the picture is simply there.
 */
export function Letterbox({
  rest = 0,
  delayMs = 300,
  durationMs = 1800,
  className,
}: LetterboxProps) {
  const style: CSSProperties &
    Record<'--bar-rest' | '--bar-delay' | '--bar-duration', string | number> = {
    '--bar-rest': Math.min(Math.max(rest, 0), 0.2) * 2,
    '--bar-delay': `${delayMs}ms`,
    '--bar-duration': `${durationMs}ms`,
  };
  return (
    <div aria-hidden="true" className={clsx(styles.letterbox, className)} style={style}>
      <div className={styles.letterboxTop} />
      <div className={styles.letterboxBottom} />
    </div>
  );
}
