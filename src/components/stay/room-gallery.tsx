import Link from 'next/link';
import type { CSSProperties } from 'react';
import { toSlide } from '@/components/content/gallery';
import { GalleryLightbox } from '@/components/content/gallery-lightbox';
import { SLIDE_ATTRIBUTE } from '@/components/content/lightbox-model';
import { Photo } from '@/components/site/photo';
import { Heading } from '@/components/ui/heading';
import { getMedia } from '@/content/media';
import type { RoomJourney } from '@/content/rooms';
import { journeyPhotoId } from './journey';
import styles from './room.module.css';

type ThumbStyle = CSSProperties & Record<'--ratio', number>;

export interface RoomGalleryProps {
  room: RoomJourney;
}

/**
 * The photographs grouped with this journey as a strip. Each thumbnail is a link to the largest
 * JPEG, which is where it leads without scripting; with scripting it opens in the same viewer as
 * the gallery page.
 */
export function RoomGallery({ room }: RoomGalleryProps) {
  const ids = room.gallery.map(journeyPhotoId);
  const headingId = `${room.slug}-photographs`;

  return (
    <section className={styles.gallery} aria-labelledby={headingId}>
      <div className="shell">
        <div className={styles.galleryHead}>
          <Heading level={2} size="md" id={headingId}>
            Photographs in this journey
          </Heading>
          <Link href="/gallery" className="link text-sm font-semibold">
            Every photograph on this website
          </Link>
        </div>
        <GalleryLightbox slides={ids.map((id) => toSlide(getMedia(id)))}>
          <ul className={styles.strip} role="list">
            {ids.map((id) => {
              const item = getMedia(id);
              const style: ThumbStyle = { '--ratio': item.aspectRatio };
              return (
                <li key={id} className={styles.stripItem} style={style}>
                  <figure>
                    <a
                      href={item.jpeg.src}
                      className={styles.stripThumb}
                      {...{ [SLIDE_ATTRIBUTE]: id }}
                    >
                      <span className="sr-only">View larger: </span>
                      <Photo id={id} sizes="(min-width: 64rem) 18rem, 62vw" />
                    </a>
                    <figcaption className={styles.stripCaption}>{item.caption}</figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </GalleryLightbox>
      </div>
    </section>
  );
}
