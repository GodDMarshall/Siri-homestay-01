import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Photo } from '@/components/site/photo';
import { getMedia, type MediaId } from '@/content/media';
import { displayLimitPx, fullWidthSizes } from './display-limit';

export interface PhotoBandProps {
  /** A photograph from the 2016 shoot. The phone photographs are never shown this large. */
  id: MediaId;
  /** Replaces the catalogue caption. It must not claim more than the photograph shows. */
  caption?: ReactNode;
  /** For a band at the top of a page. */
  priority?: boolean;
  className?: string;
}

/**
 * A photograph given the full width of the window, between two sections of text.
 * It stops growing at one and a half times its own pixel width, so on a very wide
 * screen the band is centred rather than stretched soft.
 */
export function PhotoBand({ id, caption, priority, className }: PhotoBandProps) {
  const item = getMedia(id);
  if (item.source === 'client-2026') {
    throw new Error(`PhotoBand: "${id}" is a phone photograph and may not be shown full width.`);
  }
  return (
    <figure
      className={clsx('mx-auto w-full', className)}
      style={{ maxWidth: displayLimitPx(item) }}
    >
      <Photo
        id={id}
        sizes={fullWidthSizes(item)}
        priority={priority}
        fit="cover"
        focus
        className="aspect-[4/3] sm:aspect-[2/1] lg:aspect-[21/9]"
      />
      <figcaption className="site-figure__caption shell">{caption ?? item.caption}</figcaption>
    </figure>
  );
}
