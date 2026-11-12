import clsx from 'clsx';
import Link from 'next/link';
import { useId } from 'react';
import { MotionToggle } from '@/components/cinema/motion-toggle';
import { ButtonLink } from '@/components/ui/button';
import { site } from '@/content/site';
import { EmailLink } from './email-link';
import { Logo } from './logo';

export interface SiteFooterProps {
  /** The footer's surface. The site uses night; day exists for the style guide. */
  tone?: 'night' | 'day';
}

/** The site footer: who and where we are, every page, the motion switch and the small print. */
export function SiteFooter({ tone = 'night' }: SiteFooterProps) {
  const year = new Date().getFullYear();
  const exploreId = useId();

  return (
    <footer className={clsx('site-footer', `surface-${tone}`)}>
      <div className="shell-wide">
        <div className="site-footer__main">
          <div className="site-footer__intro">
            <Link href="/" className="site-footer__home">
              <Logo label={`${site.name}, home`} className="site-footer__logo" />
            </Link>
            <p className="site-footer__tagline">{site.tagline}</p>
            <ButtonLink href={site.enquire.href} variant="secondary">
              {site.enquire.label}
            </ButtonLink>
          </div>

          <nav className="site-footer__column" aria-labelledby={exploreId}>
            <h2 className="site-footer__heading" id={exploreId}>
              Explore
            </h2>
            <ul className="site-footer__links">
              {site.nav.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="site-footer__column">
            <h2 className="site-footer__heading">Find us</h2>
            <address className="site-footer__address">
              {site.address.lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </address>
            <p>
              <a
                className="site-footer__text-link"
                href={site.mapsSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in Maps<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
          </div>

          <div className="site-footer__column">
            <h2 className="site-footer__heading">Talk to us</h2>
            <ul className="site-footer__links">
              {site.contact.phones.map((phone) => (
                <li key={phone.tel}>
                  <a href={`tel:${phone.tel}`}>{phone.display}</a>
                </li>
              ))}
              <li>
                <EmailLink email={site.contact.email} />
              </li>
            </ul>
          </div>
        </div>

        <div className="site-footer__base">
          <p className="site-footer__legal">
            <span>
              © {year} {site.name}
            </span>
            <span>Licensed homestay</span>
            <Link className="site-footer__text-link" href="/privacy">
              Privacy
            </Link>
          </p>
          <MotionToggle className="site-footer__motion" />
        </div>
      </div>
    </footer>
  );
}
