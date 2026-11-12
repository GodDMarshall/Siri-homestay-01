import type { Metadata } from 'next';
import Link from 'next/link';
import { DepthStage } from '@/components/cinema/depth-stage';
import { DoorwayArrival } from '@/components/cinema/doorway-arrival';
import { Photo } from '@/components/site/photo';
import { getMedia, isMediaId, type MediaId } from '@/content/media';
import styles from '../lab.module.css';

export const metadata: Metadata = { title: 'Motion test bench: room' };

const DEFAULT_HERO: MediaId = 'garden-bed';

/** Destination of the doorway transitions on the test bench: a hero photograph and a heading. */
export default async function CinemaLabRoomPage({ searchParams }: PageProps<'/lab/cinema/room'>) {
  const { hero, layout } = await searchParams;
  const heroId: MediaId = typeof hero === 'string' && isMediaId(hero) ? hero : DEFAULT_HERO;
  const inset = layout === 'inset';
  const item = getMedia(heroId);

  return (
    <main id="main" className={styles.page}>
      <div className={inset ? styles.heroInset : styles.heroFull} data-doorway-hero="">
        {layout === 'stage' ? (
          // The hero a room page is likely to use: the bed photograph with depth and a slow push.
          <DepthStage id={heroId} priority drift />
        ) : (
          <Photo
            id={heroId}
            sizes="100vw"
            priority
            fit="cover"
            focus
            className={styles.heroPhoto}
          />
        )}
        <DoorwayArrival photo={heroId} />
        <div className={styles.heroText}>
          <h1>Room page</h1>
          <p>{item.caption}</p>
        </div>
      </div>
      <div className={styles.block}>
        <p className={styles.note}>
          The overlay settles onto this photograph and dissolves. Focus is now on the heading above.
        </p>
        <Link href="/lab/cinema#doors" className={styles.back}>
          Back to the test bench
        </Link>
      </div>
    </main>
  );
}
