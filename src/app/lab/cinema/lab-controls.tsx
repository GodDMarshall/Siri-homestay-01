'use client';

import { useEffect, useState } from 'react';
import { useMotion } from '@/components/cinema/motion-provider';
import { getDoorwayStats, type DoorwayStats } from '@/lib/cinema/doorway-store';
import { frameLoop } from '@/lib/cinema/frame';
import { liveContexts } from '@/lib/cinema/gl-budget';
import {
  getMotionOverride,
  getTierSignals,
  isSoftwareWebglAllowed,
  setMotionOverride,
  setSoftwareWebglAllowed,
} from '@/lib/cinema/motion-store';
import type { MotionTier, TierSignals } from '@/lib/cinema/tier';
import styles from './lab.module.css';

interface Readout {
  override: MotionTier | null;
  softwareAllowed: boolean;
  signals: TierSignals | null;
  contexts: number;
  frames: number;
  lastCostMs: number;
  maxCostMs: number;
  meanCostMs: number;
  subscribers: number;
  doorway: DoorwayStats | null;
}

const CHOICES: { value: MotionTier | null; label: string }[] = [
  { value: null, label: 'Detect' },
  { value: 'full', label: 'Full' },
  { value: 'lite', label: 'Lite' },
  { value: 'still', label: 'Still' },
];

function read(): Readout {
  const loop = frameLoop();
  const { stats } = loop;
  return {
    override: getMotionOverride(),
    softwareAllowed: isSoftwareWebglAllowed(),
    signals: getTierSignals(),
    contexts: liveContexts(),
    frames: stats.frames,
    lastCostMs: stats.lastCostMs,
    maxCostMs: stats.maxCostMs,
    meanCostMs: stats.measuredFrames > 0 ? stats.totalCostMs / stats.measuredFrames : 0,
    subscribers: loop.size,
    doorway: getDoorwayStats(),
  };
}

/** Test-bench panel: force a tier, allow software WebGL, and watch what the engine is doing. */
export function LabControls() {
  const motion = useMotion();
  const [readout, setReadout] = useState<Readout | null>(null);

  useEffect(() => {
    const update = () => setReadout(read());
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className={styles.panel} data-lab-controls="">
      <fieldset className={styles.fieldset}>
        <legend>Tier</legend>
        <div className={styles.choices}>
          {CHOICES.map((choice) => (
            <button
              key={choice.label}
              type="button"
              className={styles.choice}
              aria-pressed={readout ? readout.override === choice.value : false}
              data-tier-choice={choice.value ?? 'detect'}
              onClick={() => {
                setMotionOverride(choice.value);
                setReadout(read());
              }}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={readout?.softwareAllowed ?? false}
            data-software-webgl=""
            onChange={(event) => {
              setSoftwareWebglAllowed(event.target.checked);
              setReadout(read());
            }}
          />
          Let a software renderer draw the depth stages (headless browsers)
        </label>
      </fieldset>

      <button
        type="button"
        className={styles.choice}
        data-reset-stats=""
        onClick={() => {
          frameLoop().resetStats();
          setReadout(read());
        }}
      >
        Reset frame figures
      </button>

      <dl className={styles.readout}>
        <div>
          <dt>Tier in use</dt>
          <dd data-readout="tier">{motion.ready ? motion.tier : 'detecting'}</dd>
        </div>
        <div>
          <dt>Decided by</dt>
          <dd data-readout="reason">{motion.reason}</dd>
        </div>
        <div>
          <dt>WebGL stages</dt>
          <dd data-readout="webgl">{motion.webgl ? 'on' : 'off'}</dd>
        </div>
        <div>
          <dt>WebGL found</dt>
          <dd data-readout="webgl-support">{readout?.signals?.webgl ?? 'unknown'}</dd>
        </div>
        <div>
          <dt>Live contexts</dt>
          <dd data-readout="contexts">{readout?.contexts ?? 0}</dd>
        </div>
        <div>
          <dt>Frame subscribers</dt>
          <dd data-readout="subscribers">{readout?.subscribers ?? 0}</dd>
        </div>
        <div>
          <dt>Frames run</dt>
          <dd data-readout="frames">{readout?.frames ?? 0}</dd>
        </div>
        <div>
          <dt>Script per frame (last, mean, max)</dt>
          <dd data-readout="cost">
            {readout
              ? `${readout.lastCostMs.toFixed(2)} ms, ${readout.meanCostMs.toFixed(2)} ms, ${readout.maxCostMs.toFixed(2)} ms`
              : 'none yet'}
          </dd>
        </div>
        <div>
          <dt>Last doorway</dt>
          <dd data-readout="doorway">
            {readout?.doorway
              ? `${readout.doorway.durationMs.toFixed(0)} ms move, ${readout.doorway.zoom.toFixed(1)}x, ${readout.doorway.samples} keyframes, set up in ${readout.doorway.setupMs.toFixed(1)} ms`
              : 'none yet'}
          </dd>
        </div>
      </dl>
    </div>
  );
}
