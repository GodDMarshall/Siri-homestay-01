import type { Metadata } from 'next';
import styles from '@/components/booking/booking.module.css';
import { NextSteps, STEPS_AFTER_SENDING } from '@/components/booking/next-steps';
import { ContactBlock } from '@/components/site/contact-block';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { ButtonLink, Card, Eyebrow, Heading, Notice, Section } from '@/components/ui';
import { site } from '@/content/site';
import { normaliseReference, referenceKind } from '@/lib/booking';
import { ENQUIRE_PATH, ENQUIRY_SENT_PATH } from '@/lib/enquiry/constants';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = pageMetadata({
  title: 'Enquiry sent',
  description: `What happens after you send an enquiry to ${site.name}.`,
  path: ENQUIRY_SENT_PATH,
  // A page for one visitor at one moment: nothing for a search engine.
  noIndex: true,
});

const CRUMBS = [
  { label: 'Home', href: '/' },
  { label: site.enquire.label, href: ENQUIRE_PATH },
  { label: 'Enquiry sent', href: ENQUIRY_SENT_PATH },
];

/**
 * The reference to show, or null. The page knows nothing about the enquiry: it
 * prints the value from the address only when it has the shape of an enquiry
 * reference, and reads nothing from the database.
 */
function enquiryReference(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string' || value.length > 24) return null;
  const reference = normaliseReference(value);
  return reference && referenceKind(reference) === 'enquiry' ? reference : null;
}

export default async function EnquirySentPage({ searchParams }: PageProps<'/enquire/sent'>) {
  const { ref } = await searchParams;
  const reference = enquiryReference(ref);

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: site.enquire.label, path: ENQUIRE_PATH },
          { name: 'Enquiry sent', path: ENQUIRY_SENT_PATH },
        ])}
      />
      <PageHero
        breadcrumbs={CRUMBS}
        eyebrow="Enquiry sent"
        title={reference ? 'We have your enquiry' : 'Thank you for your enquiry'}
        lead={
          reference
            ? `Thank you for writing to ${site.name}. Your enquiry has reached us, and we will get back to you to confirm whether your dates are available.`
            : 'If you have just sent the enquiry form, it has reached us and we will get back to you. If you have not sent one yet, you can do that now.'
        }
      >
        {reference ? null : <ButtonLink href={ENQUIRE_PATH}>{site.enquire.label}</ButtonLink>}
      </PageHero>

      <Section spacing="none" className="pb-section">
        <div className={styles.sentLayout}>
          <div className={styles.sentMain}>
            {reference ? (
              <Card tone="raised" padding="lg" className={styles.reference}>
                <Eyebrow>Your reference</Eyebrow>
                <p className={styles.referenceCode} data-testid="enquiry-reference">
                  {reference}
                </p>
                <p className={styles.referenceNote}>
                  Keep this reference. If you call or write to us about this enquiry, mention it and
                  we will find your details at once.
                </p>
              </Card>
            ) : null}

            <section aria-labelledby="sent-next">
              <Heading level={2} size="sm" id="sent-next" className={styles.asideHeading}>
                What happens next
              </Heading>
              <NextSteps steps={STEPS_AFTER_SENDING} />
            </section>

            <Notice title="An enquiry is not a booking">
              <p>
                Nothing is held for your dates until we have confirmed your stay with you. If you
                gave an email address, an acknowledgement may also arrive there.
              </p>
            </Notice>

            <p className={styles.onward}>
              <ButtonLink href="/location" variant="secondary">
                Finding us
              </ButtonLink>
              <ButtonLink href="/" variant="quiet">
                Back to the home page
              </ButtonLink>
            </p>
          </div>

          <section aria-labelledby="sent-talk">
            <Heading level={2} size="sm" id="sent-talk" className={styles.asideHeading}>
              Speak to us sooner
            </Heading>
            <p className={styles.asideText}>
              {reference
                ? 'If your plans change, or you would rather not wait for our reply, call us and mention your reference.'
                : 'If your plans change, or you would rather not wait for our reply, call us.'}
            </p>
            <ContactBlock />
          </section>
        </div>
      </Section>
    </>
  );
}
