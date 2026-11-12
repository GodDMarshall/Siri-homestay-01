import { toCrumbs, trailTo } from '@/components/content/trail';
import { AskUsBadge } from '@/components/site/ask-us';
import { EnquireBand } from '@/components/site/enquire-band';
import { JsonLd } from '@/components/site/json-ld';
import { PhotoFigure } from '@/components/site/photo-figure';
import { FeatureList } from '@/components/stay/feature-list';
import { RoomDoors } from '@/components/stay/room-doors';
import { StayHero } from '@/components/stay/stay-hero';
import styles from '@/components/stay/stay.module.css';
import { Eyebrow, Heading, Lead } from '@/components/ui/heading';
import { photographyNote, villasOverview } from '@/content/rooms';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/stay';
const trail = trailTo(PATH);
const [fiveVillas, ...otherStatements] = villasOverview.statements;

export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: villasOverview.statements.map((statement) => statement.text).join(' '),
  path: PATH,
});

/**
 * The five villas: what is known, what the photographs show, the three rooms to walk into, what
 * to ask and how to enquire. Every sentence is the content's own; nothing here reads the database.
 */
export default function StayPage() {
  const { photographed, askWhenYouEnquire, journeys } = villasOverview;

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <StayHero
        eyebrow={villasOverview.eyebrow}
        title={villasOverview.heading}
        lead={fiveVillas?.text ?? ''}
        breadcrumbs={toCrumbs(trail)}
      />

      <section className="section-y" aria-labelledby="stay-photographed">
        <div className={`shell ${styles.photographed}`}>
          <div className={styles.photographedIntro}>
            {otherStatements.map((statement) => (
              <Lead key={statement.id}>{statement.text}</Lead>
            ))}
            <PhotoFigure
              id="timber-wardrobe"
              sizes="(min-width: 64rem) 30rem, 100vw"
              className={styles.photographedFigure}
            />
          </div>
          <div>
            <Eyebrow>Seen in the photographs</Eyebrow>
            <Heading level={2} size="lg" id="stay-photographed" className="mt-4">
              {photographed.heading}
            </Heading>
            <p className={styles.sectionText}>{photographed.intro}</p>
            <FeatureList features={photographed.features} className="mt-8" />
            <p className={styles.dateNote}>{photographyNote}</p>
          </div>
        </div>
      </section>

      <section className={`surface-night ${styles.doors}`} aria-labelledby="stay-doors">
        <div className="shell">
          <div className={styles.doorsHead}>
            <div>
              <Eyebrow>Room journeys</Eyebrow>
              <Heading level={2} size="lg" id="stay-doors" className="mt-4">
                {journeys.heading}
              </Heading>
            </div>
            <p className={styles.doorsIntro}>{journeys.intro}</p>
          </div>
          <RoomDoors headingLevel={3} />
        </div>
      </section>

      <section className="section-y" aria-labelledby="stay-ask">
        <div className={`shell ${styles.ask}`}>
          <div>
            <AskUsBadge />
            <Heading level={2} size="lg" id="stay-ask" className="mt-4">
              {askWhenYouEnquire.heading}
            </Heading>
            <p className={styles.sectionText}>{askWhenYouEnquire.intro}</p>
          </div>
          <dl className={styles.askList}>
            {askWhenYouEnquire.items.map((item) => (
              <div key={item.id} className={styles.askItem}>
                <dt className={styles.askLabel}>{item.label}</dt>
                <dd className={styles.askQuestion}>{item.question}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <EnquireBand>{villasOverview.enquiryNote}</EnquireBand>
    </>
  );
}
