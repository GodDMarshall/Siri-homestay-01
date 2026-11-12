import clsx from 'clsx';
import type { ReactNode } from 'react';
import { getMedia, type MediaId } from '@/content/media';
import { Photo } from './photo';

export type PhotoAspect = 'natural' | '3/2' | '4/3' | '1/1' | '4/5' | '16/9';

const ASPECT_CLASS: Record<Exclude<PhotoAspect, 'natural'>, string> = {
  '3/2': 'aspect-[3/2]',
  '4/3': 'aspect-[4/3]',
  '1/1': 'aspect-square',
  '4/5': 'aspect-[4/5]',
  '16/9': 'aspect-video',
};

export interface PhotoFigureProps {
  id: MediaId;
  sizes: string;
  /** Crop to a fixed shape around the photograph's focus point. Default: its own proportions. */
  aspect?: PhotoAspect;
  /** Replaces the catalogue caption. It must not claim more than the photograph shows. */
  caption?: ReactNode;
  priority?: boolean;
  alt?: string;
  className?: string;
}

/** A photograph with its visible caption. */
export function PhotoFigure({
  id,
  sizes,
  aspect = 'natural',
  caption,
  priority,
  alt,
  className,
}: PhotoFigureProps) {
  return (
    <figure className={clsx('site-figure', className)}>
      {aspect === 'natural' ? (
        <Photo id={id} sizes={sizes} priority={priority} alt={alt} className="site-figure__photo" />
      ) : (
        <Photo
          id={id}
          sizes={sizes}
          priority={priority}
          alt={alt}
          fit="cover"
          focus
          className={clsx('site-figure__photo', ASPECT_CLASS[aspect])}
        />
      )}
      <figcaption className="site-figure__caption">{caption ?? getMedia(id).caption}</figcaption>
    </figure>
  );
}
