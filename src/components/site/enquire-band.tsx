import clsx from 'clsx';
import type { ReactNode } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { Eyebrow, Heading } from '@/components/ui/heading';
import { site } from '@/content/site';

export interface EnquireBandProps {
  title?: ReactNode;
  /**
   * The line under the title. The default says how booking works here: the
   * homestay confirms availability after the enquiry. Never replace it with a
   * claim that dates are free.
   */
  children?: ReactNode;
  /** Heading level of the title, to fit the page outline. */
  headingLevel?: 2 | 3;
  className?: string;
}

/** The closing call to action of a page: one sentence, the Enquire button and the first phone number. */
export function EnquireBand({
  title = 'Tell us your dates',
  children = 'Send an enquiry with your dates and the number of guests. We confirm availability when we reply.',
  headingLevel = 2,
  className,
}: EnquireBandProps) {
  const phone = site.contact.phones[0];

  return (
    <section className={clsx('site-enquire-band surface-night', className)}>
      <div className="site-enquire-band__inner shell">
        <div className="site-enquire-band__text">
          <Eyebrow>{site.enquire.label}</Eyebrow>
          <Heading level={headingLevel} size="lg">
            {title}
          </Heading>
          <p className="site-enquire-band__lead">{children}</p>
        </div>
        <div className="site-enquire-band__actions">
          <ButtonLink href={site.enquire.href} size="lg">
            {site.enquire.label}
          </ButtonLink>
          {phone ? (
            <ButtonLink href={`tel:${phone.tel}`} variant="quiet" size="lg">
              Or call {phone.display}
            </ButtonLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}
