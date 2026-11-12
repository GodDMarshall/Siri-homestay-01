'use client';

import { useRef } from 'react';
import { useSceneProgress } from '@/components/cinema/scroll-scene';
import styles from './lab.module.css';

/** Shows the progress of the surrounding scroll scene as a number and a bar. */
export function ProgressReadout({ label }: { label: string }) {
  const valueRef = useRef<HTMLSpanElement>(null);
  useSceneProgress((progress) => {
    if (valueRef.current) valueRef.current.textContent = progress.toFixed(3);
  });
  return (
    <p className={styles.progress} data-progress-readout="">
      <span>{label}</span> <span ref={valueRef}>0.000</span>
      <span className={styles.progressBar} aria-hidden="true" />
    </p>
  );
}
