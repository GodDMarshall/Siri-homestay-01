'use client';

import clsx from 'clsx';
import { useSyncExternalStore } from 'react';
import {
  getTiltStatus,
  requestTilt,
  stopTilt,
  subscribeTilt,
  type TiltStatus,
} from '@/lib/cinema/inputs';
import styles from './cinema.module.css';
import { useMotion } from './motion-provider';

export interface TiltToggleProps {
  className?: string;
  /** Visible label of the button. */
  label?: string;
}

const getServerStatus = (): TiltStatus => 'unsupported';

/**
 * Lets a visitor on a phone look around a depth stage by tilting the device. Nothing listens to
 * the motion sensors until this button is pressed (on iOS the press also brings up the system's
 * own permission prompt). It renders nothing on the full and still tiers, where it has no use.
 */
export function TiltToggle({ className, label = 'Tilt to look around' }: TiltToggleProps) {
  const { tier, webgl } = useMotion();
  const status = useSyncExternalStore(subscribeTilt, getTiltStatus, getServerStatus);

  if (tier !== 'lite' || !webgl || status === 'unsupported') return null;

  const on = status === 'granted';
  return (
    <div className={clsx(styles.tiltToggle, className)}>
      <button
        type="button"
        aria-pressed={on}
        className={styles.tiltButton}
        onClick={() => {
          if (on) stopTilt();
          else void requestTilt();
        }}
      >
        {label}
      </button>
      <p role="status" className={styles.tiltNote}>
        {status === 'denied'
          ? 'Motion access was not allowed. You can change this in your browser settings.'
          : ''}
      </p>
    </div>
  );
}
