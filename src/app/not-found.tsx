import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';
import { ButtonLink } from '@/components/ui/button';
import { Eyebrow, Heading, Lead } from '@/components/ui/heading';
import { site } from '@/content/site';

export const metadata: Metadata = { title: 'Page not found' };

// Answers every address that matches no page, and every notFound() call. It is
// rendered inside the root layout only, so it brings the header and footer itself.
export default function NotFound() {
  return (
    <div className="site-frame">
      <SiteHeader />
      <main id="main" tabIndex={-1} className="section-y">
        <div className="shell grid gap-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-20">
          <div className="flex flex-col items-start gap-5">
            <Eyebrow>Page not found</Eyebrow>
            <Heading level={1}>This path does not lead anywhere</Heading>
            <Lead>
              The page you asked for is not here. The address may have a small mistake in it, or the
              page may have moved.
            </Lead>
            <div className="mt-2 flex flex-wrap gap-3">
              <ButtonLink href="/">Back to the home page</ButtonLink>
              <ButtonLink href={site.enquire.href} variant="secondary">
                {site.enquire.label}
              </ButtonLink>
            </div>
          </div>
          <nav aria-labelledby="not-found-pages">
            <h2
              id="not-found-pages"
              className="font-sans text-2xs font-bold tracking-eyebrow text-ink-muted uppercase"
            >
              Or go to
            </h2>
            <ul className="mt-3 border-t border-line">
              {site.nav.map((item) => (
                <li key={item.href} className="border-b border-line">
                  <Link
                    href={item.href}
                    className="flex min-h-14 items-center font-display text-xl text-ink transition-colors duration-quick hover:text-accent"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
