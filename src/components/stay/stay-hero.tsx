import { DepthStage } from '@/components/cinema/depth-stage';
import { FilmGrain } from '@/components/cinema/film-grain';
import { HEADER_OVERLAY } from '@/components/site/site-header';
import { Breadcrumbs, type Crumb } from '@/components/ui/breadcrumbs';
import { Eyebrow, Heading } from '@/components/ui/heading';
import { getMedia, type MediaId } from '@/content/media';
import styles from './stay.module.css';

/** A single villa with its lights on at dusk, a bed showing through the picture window. */
const HERO_PHOTO: MediaId = 'ext-villa-dusk';

export interface StayHeroProps {
  eyebrow: string;
  title: string;
  lead: string;
  breadcrumbs: readonly Crumb[];
}

/**
 * The opening of the Stay page: one villa at dusk, held, with the title in the dark ground of the
 * photograph. Upright screens keep the photograph in a frame and set the words under it. The
 * photograph drifts very slowly once; nothing here follows the scroll position.
 */
export function StayHero({ eyebrow, title, lead, breadcrumbs }: StayHeroProps) {
  return (
    <header {...HEADER_OVERLAY} className={`surface-night ${styles.hero}`}>
      <figure className={styles.heroFigure}>
        <div className={styles.heroFrame}>
          <DepthStage
            id={HERO_PHOTO}
            sizes="(max-aspect-ratio: 1/1) 90vw, 92vw"
            priority
            drift={{ zoom: 1.04, push: 0.5, durationMs: 16000 }}
            focalDepth={0.35}
            className={styles.heroDepth}
          />
          <FilmGrain strength={0.08} className={styles.heroGrain} />
          <div className={styles.heroGrade} aria-hidden="true" />
        </div>
        <figcaption className={styles.heroCaption}>{getMedia(HERO_PHOTO).caption}</figcaption>
      </figure>
      <div className={styles.heroWords}>
        <Breadcrumbs items={breadcrumbs} className={styles.heroCrumbs} />
        <Eyebrow>{eyebrow}</Eyebrow>
        <Heading level={1} size="xl" className={styles.heroHeading}>
          {title}
        </Heading>
        <p className={styles.heroLead}>{lead}</p>
      </div>
    </header>
  );
}
