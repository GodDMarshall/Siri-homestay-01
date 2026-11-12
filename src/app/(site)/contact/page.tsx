import { Phone } from 'lucide-react';
import Link from 'next/link';
import { OnwardLinks } from '@/components/content/onward-links';
import { SectionIntro } from '@/components/content/section-intro';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { ContactBlock } from '@/components/site/contact-block';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { ButtonLink, Card, Eyebrow, Heading, Section } from '@/components/ui';
import { beforeYouBook, beforeYouBookIntro } from '@/content/policies';
import { site } from '@/content/site';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/contact';
const trail = trailTo(PATH);

const LEAD = 'Call us, write to us, or send an enquiry with your dates and the number of guests.';

export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: `${LEAD} ${site.name}, ${site.address.locality}, ${site.address.district}.`,
  path: PATH,
});

export default function ContactPage() {
  const phone = site.contact.phones[0];

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <PageHero
        eyebrow={trail[1]?.name}
        title="Talk to us"
        lead={LEAD}
        photoId="ext-entrance"
        breadcrumbs={toCrumbs(trail)}
      >
        <ButtonLink href={site.enquire.href}>{site.enquire.label}</ButtonLink>
        {phone ? (
          <ButtonLink href={`tel:${phone.tel}`} variant="secondary">
            <Phone aria-hidden="true" />
            Call {phone.display}
          </ButtonLink>
        ) : null}
      </PageHero>

      <section aria-labelledby="contact-details" className="section-y-sm border-t border-line">
        <div className="shell grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div>
            <SectionIntro id="contact-details" title="Phone, email and address" />
            <ContactBlock showAddress className="mt-8" />
            <Link href="/privacy" className="link mt-4 inline-flex min-h-11 items-center text-sm">
              What the enquiry form collects, and who sees it
            </Link>
          </div>

          <Card tone="raised" padding="lg" className="items-start gap-5">
            <Eyebrow>{site.enquire.label}</Eyebrow>
            <Heading level={2} size="sm">
              {beforeYouBookIntro.heading}
            </Heading>
            <p className="text-ink-muted">{beforeYouBookIntro.intro}</p>
            <dl className="w-full border-b border-line">
              {beforeYouBook.map((item) => (
                <div key={item.id} className="border-t border-line py-4">
                  <dt className="font-display text-xl">{item.title}</dt>
                  <dd className="mt-1 text-sm text-ink-muted">{item.text}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-ink-muted">{beforeYouBookIntro.closing}</p>
            <ButtonLink href={site.enquire.href} size="lg">
              {site.enquire.label}
            </ButtonLink>
          </Card>
        </div>
      </section>

      <Section spacing="sm" className="border-t border-line">
        <OnwardLinks to={['location', 'stay', 'gallery']} title="Before you write" />
      </Section>
    </>
  );
}
