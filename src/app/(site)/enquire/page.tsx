import type { Metadata } from 'next';
import { BeforeYouBook } from '@/components/booking/before-you-book';
import styles from '@/components/booking/booking.module.css';
import { PhoneLinks } from '@/components/booking/contact-links';
import { EnquiryForm } from '@/components/booking/enquiry-form';
import { NextSteps, STEPS_BEFORE_SENDING } from '@/components/booking/next-steps';
import { RoomNote } from '@/components/booking/room-note';
import { ContactBlock } from '@/components/site/contact-block';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { Card, Heading, Notice, Section } from '@/components/ui';
import { getEstateFact } from '@/content/facts';
import { beforeYouBookIntro, enquiryConsentText } from '@/content/policies';
import { getRoomJourney } from '@/content/rooms';
import { site } from '@/content/site';
import { todayInTimeZone } from '@/lib/dates';
import { sendEnquiry } from '@/lib/enquiry/actions';
import { ENQUIRE_PATH } from '@/lib/enquiry/constants';
import { initialEnquiryState } from '@/lib/enquiry/form-state';
import { issueFormToken } from '@/lib/enquiry/spam-guard';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = pageMetadata({
  title: 'Enquire',
  description: `Send ${site.name} your dates and the size of your group. We reply to confirm availability and the tariff. This is an enquiry, not a booking, and no payment is taken on this website.`,
  path: ENQUIRE_PATH,
});

const CRUMBS = [
  { label: 'Home', href: '/' },
  { label: site.enquire.label, href: ENQUIRE_PATH },
];

/**
 * The token that times the form. It needs SESSION_SECRET and nothing else, so
 * the page renders without the database. Null only when a production server was
 * started without the secret: the form cannot be accepted then, and the page
 * says how to reach the homestay instead.
 */
function formTokenOrNull(): string | null {
  try {
    return issueFormToken();
  } catch (error) {
    console.error(
      'Enquiry form: no form token could be issued.',
      error instanceof Error ? error.message : 'unknown error',
    );
    return null;
  }
}

export default async function EnquirePage({ searchParams }: PageProps<'/enquire'>) {
  const { room } = await searchParams;
  // Only a room journey that exists is noted; anything else in the address is ignored.
  const journey = typeof room === 'string' ? getRoomJourney(room) : undefined;
  const formToken = formTokenOrNull();
  const villasFact = getEstateFact('villas');

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: site.enquire.label, path: ENQUIRE_PATH },
        ])}
      />
      <PageHero
        breadcrumbs={CRUMBS}
        eyebrow={site.enquire.label}
        title="Enquire about a stay"
        lead="This is an enquiry, not a booking. Tell us your dates and the size of your group, and we confirm availability and the tariff when we reply."
      />

      <Section spacing="none" className="pb-section">
        <div className={styles.layout}>
          <Card tone="raised" padding="lg">
            <div className="mb-8 grid gap-2">
              <Heading level={2} size="md">
                Your enquiry
              </Heading>
              {formToken ? (
                <p className="text-sm text-ink-muted">
                  Every field is needed unless it is marked optional.
                </p>
              ) : null}
            </div>
            {formToken ? (
              <EnquiryForm
                action={sendEnquiry}
                initialState={initialEnquiryState(formToken, { room: journey?.slug ?? '' })}
                today={todayInTimeZone()}
                consentText={enquiryConsentText}
                villasHint={villasFact?.note ?? ''}
                paymentNote={beforeYouBookIntro.closing}
                roomTitle={journey?.title ?? null}
                roomNote={journey ? <RoomNote room={journey} /> : undefined}
              />
            ) : (
              <Notice tone="warning" title="The enquiry form is not available at the moment">
                <p>
                  Please call us, or write to us, with your dates and the size of your group. We
                  confirm availability and the tariff when we reply.
                </p>
                <PhoneLinks />
              </Notice>
            )}
          </Card>

          <div className={styles.aside}>
            {formToken ? (
              <section>
                <Heading level={2} size="sm" className={styles.asideHeading}>
                  What happens next
                </Heading>
                <NextSteps steps={STEPS_BEFORE_SENDING} />
              </section>
            ) : null}
            <section>
              <Heading level={2} size="sm" className={styles.asideHeading}>
                Prefer to talk?
              </Heading>
              <p className={styles.asideText}>
                Call us, or write to us, with your dates and the size of your group.
              </p>
              <ContactBlock />
            </section>
          </div>
        </div>
      </Section>

      <BeforeYouBook />
    </>
  );
}
