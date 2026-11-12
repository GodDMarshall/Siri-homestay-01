import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { Eyebrow, Heading } from '@/components/ui/heading';
import { estateIntro } from '@/content/facts';
import { experiencesIntro } from '@/content/experiences';
import { exploreIntro } from '@/content/home';
import { locationIntro } from '@/content/location';
import { villasOverview } from '@/content/rooms';
import { site } from '@/content/site';

export type OnwardId =
  'explore' | 'stay' | 'estate' | 'experiences' | 'gallery' | 'location' | 'contact' | 'enquire';

export interface OnwardTarget {
  href: string;
  /** One line under the link: the destination's own heading where the content has one. */
  text: string;
}

/** Where each link leads. Exported so a test can hold every address to a real page. */
export const ONWARD_TARGETS: Record<OnwardId, OnwardTarget> = {
  explore: { href: '/explore', text: exploreIntro.heading },
  stay: { href: '/stay', text: villasOverview.heading },
  estate: { href: '/estate', text: estateIntro.heading },
  experiences: { href: '/experiences', text: experiencesIntro.heading },
  gallery: { href: '/gallery', text: 'Every photograph on this website' },
  location: { href: '/location', text: locationIntro.heading },
  contact: { href: '/contact', text: 'Phone numbers, email and address' },
  enquire: { href: site.enquire.href, text: 'Send your dates and the number of guests' },
};

/** The label a destination carries in the site's navigation. */
function navLabel(href: string): string {
  if (href === site.enquire.href) return site.enquire.label;
  return site.nav.find((item) => item.href === href)?.label ?? href;
}

export interface OnwardLinksProps {
  /** Two or three pages that follow naturally from this one. */
  to: readonly OnwardId[];
  title?: string;
  className?: string;
}

/** The route onward at the foot of a reading page: a short list of related pages. */
export function OnwardLinks({ to, title = 'Keep looking', className }: OnwardLinksProps) {
  const headingId = useId();
  return (
    <nav aria-labelledby={headingId} className={className}>
      <div className="flex flex-col items-start gap-4">
        <Eyebrow>Next</Eyebrow>
        <Heading level={2} size="md" id={headingId}>
          {title}
        </Heading>
      </div>
      <ul className="mt-8 grid gap-x-10 border-t border-line md:grid-cols-3 md:border-t-0">
        {to.map((id) => {
          const target = ONWARD_TARGETS[id];
          return (
            <li key={id} className="border-b border-line md:border-t md:border-b-0">
              <Link
                href={target.href}
                className="group flex min-h-24 items-start justify-between gap-4 py-5 text-ink"
              >
                <span className="flex flex-col gap-1.5">
                  <span className="font-display text-2xl transition-colors duration-quick group-hover:text-accent">
                    {navLabel(target.href)}
                  </span>
                  <span className="text-sm text-ink-muted">{target.text}</span>
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="mt-2 size-5 flex-none text-tile transition-transform duration-base group-hover:translate-x-1"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
