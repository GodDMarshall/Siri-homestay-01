import { Fragment } from 'react';
import { OnwardLinks } from '@/components/content/onward-links';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { EmailLink } from '@/components/site/email-link';
import { JsonLd } from '@/components/site/json-ld';
import { Breadcrumbs, Eyebrow, Heading, Lead, Prose, Section } from '@/components/ui';
import { privacyNotice } from '@/content/policies';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/privacy';
const trail = trailTo(PATH, privacyNotice.eyebrow);

export const metadata = pageMetadata({
  title: privacyNotice.eyebrow,
  description: privacyNotice.summary,
  path: PATH,
});

/** The section that ends with how to reach the homestay. */
const CONTACT_SECTION = 'your-choices';

export default function PrivacyPage() {
  const { contact, sections } = privacyNotice;

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <article>
        <header className="shell-reading flex flex-col items-start gap-5 pt-[clamp(2rem,1rem+5vw,5.5rem)] pb-10">
          <Breadcrumbs items={toCrumbs(trail)} />
          <Eyebrow>{privacyNotice.eyebrow}</Eyebrow>
          <Heading level={1} size="lg">
            {privacyNotice.heading}
          </Heading>
          <Lead>{privacyNotice.summary}</Lead>
          <p className="text-sm text-ink-muted">
            Last reviewed on{' '}
            <time dateTime={privacyNotice.lastReviewed}>{privacyNotice.lastReviewedLabel}</time>
          </p>
        </header>

        <div className="shell-reading pb-section-sm">
          <nav
            aria-labelledby="privacy-contents"
            className="rounded-md border border-line bg-raised px-6 py-5"
          >
            <h2
              id="privacy-contents"
              className="font-sans text-2xs font-bold tracking-caps text-ink-muted uppercase"
            >
              On this page
            </h2>
            <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="link inline-flex min-h-11 items-center text-sm"
                  >
                    {section.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <Prose className="mt-12">
            {sections.map((section) => (
              <Fragment key={section.id}>
                <h2 id={section.id} tabIndex={-1}>
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.items ? (
                  <dl>
                    {section.items.map((item) => (
                      <Fragment key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>{item.detail}</dd>
                      </Fragment>
                    ))}
                  </dl>
                ) : null}
                {section.id === CONTACT_SECTION ? (
                  <ul className="list-none pl-0">
                    {contact.phones.map((phone) => (
                      <li key={phone.tel}>
                        <a
                          href={`tel:${phone.tel}`}
                          className="link inline-flex min-h-11 items-center"
                        >
                          {phone.display}
                        </a>
                      </li>
                    ))}
                    <li>
                      <EmailLink
                        email={contact.email}
                        className="link inline-block py-2.5 wrap-anywhere"
                      />
                    </li>
                  </ul>
                ) : null}
              </Fragment>
            ))}
          </Prose>
        </div>
      </article>

      <Section spacing="sm" className="border-t border-line">
        <OnwardLinks to={['enquire', 'contact', 'location']} title="From here" />
      </Section>
    </>
  );
}
