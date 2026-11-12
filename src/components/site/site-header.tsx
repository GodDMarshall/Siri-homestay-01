import clsx from 'clsx';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui/button';
import { site } from '@/content/site';
import { EmailLink } from './email-link';
import { HeaderFrame } from './header-frame';
import { Logo } from './logo';
import { MobileMenu } from './mobile-menu';
import { NavLinks } from './site-nav';

/**
 * Spread on the element at the top of a page that the header should lie over
 * (a cinematic hero): `<section {...HEADER_OVERLAY}>`. While such an element is on
 * the page the header starts transparent and turns solid once the page scrolls.
 * Pages without it get the solid header from the start.
 */
export const HEADER_OVERLAY = { 'data-header-overlay': '' } as const;

export interface SiteHeaderProps {
  /** The surface of the solid header. The site uses night; day exists for the style guide. */
  tone?: 'night' | 'day';
  /** False pins the header in its top-of-page state, for previews. */
  scrollAware?: boolean;
  /** Id of the menu panel, when more than one header is on a page. */
  menuId?: string;
}

/**
 * The site header: logo, the navigation from src/content/site.ts, and the Enquire
 * button. Below the `nav` breakpoint the links move into a full-screen menu.
 * It must sit directly inside an element with the class `site-frame`, next to <main>.
 */
export function SiteHeader({
  tone = 'night',
  scrollAware = true,
  menuId = 'site-menu',
}: SiteHeaderProps) {
  // The logo names the link. Only one of the two is displayed, so only one is read.
  const homeLabel = `${site.name}, home`;
  const home = (
    <Link href="/" className="site-header__home">
      <Logo label={homeLabel} className="site-header__logo site-header__logo--full" />
      <Logo
        variant="mark"
        label={homeLabel}
        className="site-header__logo site-header__logo--mark"
      />
    </Link>
  );

  return (
    <HeaderFrame className={clsx('site-header', `surface-${tone}`)} scrollAware={scrollAware}>
      <div className="site-header__bar shell-wide">
        {home}
        <nav className="site-header__nav" aria-label="Main">
          <NavLinks
            items={site.nav}
            className="site-header__links"
            linkClassName="site-header__link"
          />
        </nav>
        <div className="site-header__actions">
          <ButtonLink href={site.enquire.href} size="sm">
            {site.enquire.label}
          </ButtonLink>
          <MobileMenu menuId={menuId} items={site.nav} brand={home}>
            <ButtonLink href={site.enquire.href} size="lg" block>
              {site.enquire.label}
            </ButtonLink>
            <ul className="site-menu__contact">
              {site.contact.phones.map((phone) => (
                <li key={phone.tel}>
                  <a href={`tel:${phone.tel}`}>{phone.display}</a>
                </li>
              ))}
              <li>
                <EmailLink email={site.contact.email} />
              </li>
            </ul>
          </MobileMenu>
        </div>
      </div>
    </HeaderFrame>
  );
}
