'use client';

import clsx from 'clsx';
import { useId, useState } from 'react';
import styles from './cinema.module.css';
import { useMotion } from './motion-provider';

export interface MotionToggleProps {
  className?: string;
  /** Visible label of the switch. */
  label?: string;
}

/**
 * The visitor's own "Reduce motion" switch. Switched on, photographs stay still, scenes become
 * ordinary sections and the doorway transition becomes a plain page change; the choice is kept in
 * a cookie for a year. When the device itself asks for reduced motion the switch shows as on and
 * says why it cannot be turned off here.
 */
export function MotionToggle({ className, label = 'Reduce motion' }: MotionToggleProps) {
  const { reduced, systemReduced, setReduced } = useMotion();
  const hintId = useId();
  const [announcement, setAnnouncement] = useState('');
  const on = reduced || systemReduced;

  const toggle = () => {
    if (systemReduced) {
      setAnnouncement('Your device asks for reduced motion, so motion stays off on this site.');
      return;
    }
    const next = !reduced;
    setReduced(next);
    setAnnouncement(
      next
        ? 'Motion reduced. Photographs now stay still.'
        : 'Motion on. Photographs move as you scroll.',
    );
  };

  return (
    <div className={clsx(styles.motionToggle, className)}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-disabled={systemReduced || undefined}
        aria-describedby={hintId}
        className={styles.motionSwitch}
        onClick={toggle}
      >
        <span className={styles.motionTrack} aria-hidden="true">
          <span className={styles.motionThumb} />
        </span>
        <span className={styles.motionLabel}>{label}</span>
      </button>
      <p id={hintId} className={styles.motionHint}>
        {systemReduced
          ? 'Your device asks for reduced motion, so photographs stay still.'
          : 'Keeps photographs still and turns off scroll effects.'}
      </p>
      <p role="status" aria-live="polite" className={styles.srOnly}>
        {announcement}
      </p>
    </div>
  );
}
