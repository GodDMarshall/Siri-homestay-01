import clsx from 'clsx';
import type { CSSProperties } from 'react';
import { getMedia, toSrcSet, type MediaId } from '@/content/media';

export interface PhotoProps {
  /** Catalogue id of the photograph, e.g. 'ext-wide-dusk'. */
  id: MediaId;
  /**
   * How wide the photograph is shown, as a `sizes` value, so the browser can pick
   * the right file: "100vw" for full-bleed, "(min-width: 64rem) 50vw, 100vw" for a
   * half column.
   */
  sizes: string;
  /** For the one photograph at the top of a page: loads at once and with high priority. */
  priority?: boolean;
  /** Classes for the <picture> box. With `fit`, this is what gives the box its size. */
  className?: string;
  /** Classes for the <img> inside. */
  imgClassName?: string;
  /**
   * Omit to show the whole photograph at its own proportions. With `cover` or
   * `contain` the photograph fills a box that `className` sizes (an aspect ratio,
   * or absolute positioning inside a sized parent).
   */
  fit?: 'cover' | 'contain';
  /** With `fit="cover"`: keep the photograph's focus point in view when it is cropped. */
  focus?: boolean;
  /** Replaces the catalogue's text alternative. Pass "" when the photograph is decoration. */
  alt?: string;
}

function percent(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`;
}

/**
 * A photograph from the catalogue as a <picture>: AVIF and WebP in several widths,
 * the JPEG as the fallback, explicit dimensions so nothing shifts while it loads,
 * and its blurred preview over its dominant colour until then.
 */
export function Photo({
  id,
  sizes,
  priority = false,
  className,
  imgClassName,
  fit,
  focus = false,
  alt,
}: PhotoProps) {
  const item = getMedia(id);

  // With `contain` the box is larger than the photograph, so a backdrop would show around it.
  const boxStyle: CSSProperties | undefined =
    fit === 'contain'
      ? undefined
      : { backgroundColor: item.dominantColor, backgroundImage: `url("${item.blurDataUrl}")` };

  const imgStyle: CSSProperties | undefined =
    focus && fit === 'cover'
      ? { objectPosition: `${percent(item.focus.x)} ${percent(item.focus.y)}` }
      : undefined;

  return (
    <picture
      className={clsx('site-photo', fit && `site-photo--${fit}`, className)}
      style={boxStyle}
    >
      <source type="image/avif" srcSet={toSrcSet(item.avif)} sizes={sizes} />
      <source type="image/webp" srcSet={toSrcSet(item.webp)} sizes={sizes} />
      <img
        src={item.jpeg.src}
        width={item.jpeg.width}
        height={item.jpeg.height}
        alt={alt ?? item.alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        className={imgClassName}
        style={imgStyle}
      />
    </picture>
  );
}
