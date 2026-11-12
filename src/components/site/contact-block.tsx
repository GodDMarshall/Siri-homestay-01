import clsx from 'clsx';
import { Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { site } from '@/content/site';
import { EmailLink } from './email-link';

export interface ContactBlockProps {
  /** Also show the postal address and the link to a maps search. */
  showAddress?: boolean;
  className?: string;
}

/**
 * How to reach the homestay: the phone numbers as tel: links, the email address,
 * and a WhatsApp button that appears only once `site.contact.whatsapp` is set.
 */
export function ContactBlock({ showAddress = false, className }: ContactBlockProps) {
  const { phones, email, whatsapp, person } = site.contact;

  return (
    <div className={clsx('site-contact', className)}>
      <dl className="site-contact__list">
        <div className="site-contact__row">
          <dt>
            <Phone aria-hidden="true" />
            <span>Phone</span>
          </dt>
          <dd>
            <ul>
              {phones.map((phone) => (
                <li key={phone.tel}>
                  <a className="site-contact__link" href={`tel:${phone.tel}`}>
                    {phone.display}
                  </a>
                </li>
              ))}
            </ul>
            <p className="site-contact__note">Ask for {person}.</p>
          </dd>
        </div>
        <div className="site-contact__row">
          <dt>
            <Mail aria-hidden="true" />
            <span>Email</span>
          </dt>
          <dd>
            <EmailLink email={email} className="site-contact__link site-contact__link--email" />
          </dd>
        </div>
        {showAddress ? (
          <div className="site-contact__row">
            <dt>
              <MapPin aria-hidden="true" />
              <span>Address</span>
            </dt>
            <dd>
              <address>
                {site.address.lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </address>
              <a
                className="link site-contact__maps"
                href={site.mapsSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in Maps<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
      {whatsapp ? (
        <ButtonLink
          href={`https://wa.me/${whatsapp}`}
          variant="secondary"
          target="_blank"
          className="site-contact__whatsapp"
        >
          <MessageCircle aria-hidden="true" />
          Message us on WhatsApp<span className="sr-only"> (opens in a new tab)</span>
        </ButtonLink>
      ) : null}
    </div>
  );
}
