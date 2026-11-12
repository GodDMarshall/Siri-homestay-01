'use client';

import clsx from 'clsx';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { frameLoop } from '@/lib/cinema/frame';
import { PINNED, createSmoother, elementProgress } from '@/lib/cinema/scroll';
import styles from './cinema.module.css';
import { useMotion } from './motion-provider';

export type SceneListener = (progress: number) => void;

export interface SceneApi {
  /** The listener is called at once with the current progress, then on every change. */
  subscribe: (listener: SceneListener) => () => void;
  getProgress: () => number;
}

const SceneContext = createContext<SceneApi | null>(null);

/** The scroll scene this component is inside, or null. */
export function useScene(): SceneApi | null {
  return useContext(SceneContext);
}

/**
 * Calls `listener` with the progress (0 to 1) of the surrounding scroll scene: once on mount and
 * then on every change, inside the shared animation frame. Outside a scene, and on the `still`
 * tier, the listener is called once with 0. Write to the DOM from the listener; do not set React
 * state on every call.
 */
export function useSceneProgress(listener: SceneListener): void {
  const scene = useScene();
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => {
    if (!scene) {
      latest.current(0);
      return undefined;
    }
    return scene.subscribe((progress) => latest.current(progress));
  }, [scene]);
}

export interface ScrollSceneProps {
  children: ReactNode;
  /**
   * Height of the scene in viewport heights on the full tier; the stage stays pinned for
   * `length - 1` of them. Default 2.5.
   */
  length?: number;
  /** The same on the lite tier. Default: two thirds of the scrolling distance of `length`. */
  liteLength?: number;
  /** Time constant of the progress smoothing in ms; 0 follows the scroll position exactly. */
  smoothing?: number;
  /** Accessible name of the section, when it has no heading of its own. */
  label?: string;
  id?: string;
  className?: string;
  stageClassName?: string;
}

const DEFAULT_LENGTH = 2.5;
const DEFAULT_SMOOTHING_MS = 90;

/**
 * A tall section whose content (the "stage") stays pinned to the viewport while the visitor
 * scrolls through it. The stage carries the CSS variable `--p`, the progress from 0 to 1, and
 * children can follow it with `useSceneProgress`. Scrolling is always the browser's own: nothing
 * is intercepted. On the `still` tier, with reduced motion or without JavaScript the section is
 * an ordinary one and its children simply follow each other.
 */
export function ScrollScene({
  children,
  length = DEFAULT_LENGTH,
  liteLength,
  smoothing = DEFAULT_SMOOTHING_MS,
  label,
  id,
  className,
  stageClassName,
}: ScrollSceneProps) {
  const { tier } = useMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(0);
  const listenersRef = useRef(new Set<SceneListener>());

  const api = useMemo<SceneApi>(
    () => ({
      subscribe(listener) {
        listenersRef.current.add(listener);
        listener(progressRef.current);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      getProgress: () => progressRef.current,
    }),
    [],
  );

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return undefined;
    const listeners = listenersRef.current;

    const publish = (progress: number) => {
      progressRef.current = progress;
      stage.style.setProperty('--p', progress.toFixed(4));
      for (const listener of Array.from(listeners)) listener(progress);
    };

    if (tier === 'still') {
      // Ordinary section: nothing is pinned and nothing follows the scroll position.
      stage.style.removeProperty('--p');
      progressRef.current = 0;
      for (const listener of Array.from(listeners)) listener(0);
      return undefined;
    }

    const smoother = createSmoother(smoothing, 0.0004, progressRef.current);
    let stopMeasure: (() => void) | null = null;
    let stopUpdate: (() => void) | null = null;
    let first = true;

    const sleep = () => {
      stopMeasure?.();
      stopUpdate?.();
      stopMeasure = null;
      stopUpdate = null;
    };

    const measure = () => {
      const rect = section.getBoundingClientRect();
      smoother.setTarget(elementProgress(rect.top, rect.height, stage.offsetHeight, PINNED));
    };

    const update = (_time: number, dtMs: number) => {
      if (first) {
        // Arriving in the middle of a scene (reload, back button): no catching-up animation.
        first = false;
        smoother.jump(smoother.target);
        publish(smoother.value);
        sleep();
        return;
      }
      const before = smoother.value;
      const moving = smoother.step(dtMs);
      if (smoother.value !== before) publish(smoother.value);
      if (!moving) sleep();
    };

    const wake = () => {
      if (stopMeasure) return;
      stopMeasure = frameLoop().subscribe(measure, 'measure');
      stopUpdate = frameLoop().subscribe(update, 'update');
    };

    let listening = false;
    const listen = (on: boolean) => {
      if (on === listening) return;
      listening = on;
      // Lets CSS pause endless decorations (grain, the scroll cue) while the scene is away.
      section.toggleAttribute('data-active', on);
      if (on) {
        window.addEventListener('scroll', wake, { passive: true });
        window.addEventListener('resize', wake, { passive: true });
        wake();
      } else {
        window.removeEventListener('scroll', wake);
        window.removeEventListener('resize', wake);
      }
    };

    // The scene only listens to scrolling while it is on, or close to, the screen.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        listen(entry.isIntersecting);
        // One last measurement on the way out leaves the progress at exactly 0 or 1.
        if (!entry.isIntersecting) wake();
      },
      { rootMargin: '20% 0px 20% 0px' },
    );
    observer.observe(section);

    return () => {
      observer.disconnect();
      listen(false);
      sleep();
    };
  }, [tier, smoothing]);

  const pinned = Math.max(0, length - 1);
  const style: CSSProperties & Record<'--scene-length' | '--scene-length-lite', number> = {
    '--scene-length': length,
    '--scene-length-lite': liteLength ?? 1 + (pinned * 2) / 3,
  };

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-label={label}
      className={clsx(styles.scene, className)}
      style={style}
    >
      <div ref={stageRef} className={clsx(styles.sceneStage, stageClassName)}>
        <SceneContext value={api}>{children}</SceneContext>
      </div>
    </section>
  );
}
