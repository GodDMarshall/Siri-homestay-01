import { Container } from '@/components/ui/container';
import { Eyebrow, Heading, Lead } from '@/components/ui/heading';
import { beforeYouBook, beforeYouBookIntro } from '@/content/policies';
import styles from './booking.module.css';

/** What the homestay confirms when it replies: the content's own list, as it is. */
export function BeforeYouBook() {
  return (
    <section className={styles.confirmBand} aria-labelledby="before-you-book">
      <Container className="section-y-sm">
        <div className={styles.confirmIntro}>
          <Eyebrow>Before you book</Eyebrow>
          <Heading level={2} size="md" id="before-you-book">
            {beforeYouBookIntro.heading}
          </Heading>
          <Lead>{beforeYouBookIntro.intro}</Lead>
        </div>
        <dl className={styles.confirmList}>
          {beforeYouBook.map((item) => (
            <div key={item.id} className={styles.confirmItem}>
              <dt>{item.title}</dt>
              <dd>{item.text}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.confirmClosing}>{beforeYouBookIntro.closing}</p>
      </Container>
    </section>
  );
}
