import clsx from 'clsx';
import type { CSSProperties, ReactNode } from 'react';
import styles from './cinema.module.css';

export type CaptionPlacement =
  'bottom-left' | 'bottom-center' | 'bottom-right' | 'center' | 'center-left' | 'top-left';

export interface SceneCaptionProps {
  children: ReactNode;
  /** Scene progress (0 to 1) at which the text has fully arrived. 0 means it is there from the start. */
  from?: number;
  /** Scene progress at which the text starts to leave. 1 means it stays to the end. */
  to?: number;
  /** Share of the scene's progress the text takes to arrive and to leave. Default 0.08. */
  fade?: number;
  /** Where on the stage the text sits. Keep it off bright windows. Default "bottom-left". */
  placement?: CaptionPlacement;
  className?: string;
}

const PLACEMENT_CLASS: Record<CaptionPlacement, string | undefined> = {
  'bottom-left': styles.captionBottomLeft,
  'bottom-center': styles.captionBottomCenter,
  'bottom-right': styles.captionBottomRight,
  center: styles.captionCenter,
  'center-left': styles.captionCenterLeft,
  'top-left': styles.captionTopLeft,
};

type CaptionStyle = CSSProperties & Record<'--from' | '--to' | '--fade', number>;

/**
 * Text over the stage of a `ScrollScene` that arrives and leaves with the scroll progress. A
 * dark scrim is always drawn behind it, so it stays readable on any photograph. The text is in
 * the document at all times (screen readers and search engines read it in order); on the `still`
 * tier, with reduced motion and without JavaScript it is an ordinary block on the night surface.
 */
export function SceneCaption({
  children,
  from = 0,
  to = 1,
  fade = 0.08,
  placement = 'bottom-left',
  className,
}: SceneCaptionProps) {
  const span = Math.max(fade, 0.001);
  const style: CaptionStyle = {
    // Text that is there from the start (or stays to the end) skips that fade altogether.
    '--from': from <= 0 ? -1 : from - span,
    '--to': to >= 1 ? 2 : to,
    '--fade': span,
  };
  return (
    <div className={clsx(styles.caption, PLACEMENT_CLASS[placement], className)} style={style}>
      <div className={styles.captionBody}>{children}</div>
    </div>
  );
}
