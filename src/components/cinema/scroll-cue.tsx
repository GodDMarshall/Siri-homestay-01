import clsx from 'clsx';
import styles from './cinema.module.css';

export interface ScrollCueProps {
  /** The word shown above the line. Default "Scroll". */
  label?: string;
  className?: string;
}

/**
 * A small hint at the foot of the first scene that there is more below. It fades as soon as the
 * visitor starts to scroll. Decoration only: hidden from assistive technology, and absent where
 * scenes are ordinary sections (`still` tier, reduced motion, no JavaScript).
 */
export function ScrollCue({ label = 'Scroll', className }: ScrollCueProps) {
  return (
    <div aria-hidden="true" className={clsx(styles.scrollCue, className)}>
      <span className={styles.scrollCueLabel}>{label}</span>
      <span className={styles.scrollCueLine} />
    </div>
  );
}
