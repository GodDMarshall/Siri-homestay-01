'use client';

import { useRef } from 'react';
import { useMotion } from '@/components/cinema/motion-provider';
import { useSceneProgress } from '@/components/cinema/scroll-scene';
import {
  VIEW_AWAY_ATTRIBUTE,
  VIEW_FRAME_ATTRIBUTE,
  viewsOnScreen,
  type ViewTiming,
} from './timing';

export interface ViewSwitchProps {
  /** One entry per view, in the order of the frames in the document. */
  timings: readonly ViewTiming[];
}

/**
 * Takes the pictures of a pinned scene that cannot be seen out of the layout: the ones still to
 * come and the ones a later picture has covered. A depth stage that is not laid out gives its
 * drawing surface back, so the scene never holds more than two at once (the one on show and the
 * one dissolving in over it), which is what the motion engine allows a phone.
 *
 * It writes one attribute per frame, and only when the answer changes. Where scenes are ordinary
 * sections (the still tier) every picture stays in the page.
 */
export function ViewSwitch({ timings }: ViewSwitchProps) {
  const markerRef = useRef<HTMLSpanElement>(null);
  const { tier } = useMotion();

  useSceneProgress((progress) => {
    const frames = markerRef.current?.parentElement?.querySelectorAll<HTMLElement>(
      `[${VIEW_FRAME_ATTRIBUTE}]`,
    );
    if (!frames) return;
    const needed = viewsOnScreen(timings, progress);
    frames.forEach((frame, index) => {
      const away = tier !== 'still' && needed[index] === false;
      if (frame.hasAttribute(VIEW_AWAY_ATTRIBUTE) !== away) {
        frame.toggleAttribute(VIEW_AWAY_ATTRIBUTE, away);
      }
    });
  });

  return <span ref={markerRef} hidden />;
}
