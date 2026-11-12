import clsx from 'clsx';
import type { CSSProperties } from 'react';
import { Photo } from '@/components/site/photo';
import { getMedia } from '@/content/media';
import { printAspectRatio, type ScenePrint } from '@/content/scenes';
import styles from './home.module.css';
import { scenePhotoId } from './photo-id';

export interface PrintProps {
  /** The photograph, its shape, its focus and its drift, from src/content/scenes.ts. */
  print: ScenePrint;
  /** How wide it is shown, as a `sizes` value. */
  sizes: string;
  /** Give it a mat: for the phone photographs, which are shown small. */
  framed?: boolean;
  className?: string;
}

type PrintStyle = CSSProperties & Record<'--ar' | '--fx' | '--fy' | '--drift', number>;

/**
 * A photograph as a print in a reading scene: cropped to a shape around its focus point, with
 * its catalogue caption (which ends with the year it was taken) underneath. Where motion runs
 * it drifts against the page as it crosses the screen.
 */
export function Print({ print, sizes, framed = false, className }: PrintProps) {
  const id = scenePhotoId(print.mediaId);
  const item = getMedia(id);
  const focus = print.focus ?? item.focus;
  const style: PrintStyle = {
    '--ar': printAspectRatio(print.aspect),
    '--fx': focus.x,
    '--fy': focus.y,
    '--drift': print.drift,
  };
  return (
    <figure
      className={clsx('site-figure', styles.print, styles.drift, framed && styles.framed, className)}
      style={style}
    >
      <Photo
        id={id}
        sizes={sizes}
        fit="cover"
        className={styles.printPhoto}
        imgClassName={styles.printImage}
      />
      <figcaption className="site-figure__caption">{item.caption}</figcaption>
    </figure>
  );
}
