import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Photo } from '@/components/site/photo';
import type { MediaId } from '@/content/media';

export interface PhotoSetProps {
  /** Two or three photographs that are evidence for the same statement. */
  ids: readonly MediaId[];
  /** One caption for the set, in the content's own words. */
  caption: ReactNode;
  /** Width of one photograph, as a `sizes` value. */
  sizes: string;
  /** Crop every photograph to the same shape so the set reads as a row. */
  aspect?: '3/2' | '4/3';
  className?: string;
}

const ASPECT_CLASS = { '3/2': 'aspect-[3/2]', '4/3': 'aspect-[4/3]' } as const;

/** Photographs side by side under one caption. Each keeps its own text alternative. */
export function PhotoSet({ ids, caption, sizes, aspect = '3/2', className }: PhotoSetProps) {
  return (
    <figure className={clsx('site-figure', className)}>
      <div
        className={clsx(
          'grid gap-3 sm:gap-4',
          ids.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
        )}
      >
        {ids.map((id) => (
          <Photo
            key={id}
            id={id}
            sizes={sizes}
            fit="cover"
            focus
            className={clsx('site-figure__photo', ASPECT_CLASS[aspect])}
          />
        ))}
      </div>
      <figcaption className="site-figure__caption">{caption}</figcaption>
    </figure>
  );
}
