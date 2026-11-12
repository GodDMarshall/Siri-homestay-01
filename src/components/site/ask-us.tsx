import clsx from 'clsx';
import { MessageCircleQuestion } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { site } from '@/content/site';

/**
 * The badge on anything that comes from an older page of the homestay's website
 * (status B in the facts file): offered as something to ask about, never promised.
 */
export function AskUsBadge({ label = 'Ask us' }: { label?: string }) {
  return (
    <Badge tone="info">
      <MessageCircleQuestion aria-hidden="true" />
      {label}
    </Badge>
  );
}

export interface AskUsProps {
  /** Defaults to "Ask us when you enquire". */
  title?: ReactNode;
  /** What to ask about, in the content's own words (for example `askUsNote`). */
  children: ReactNode;
  /** Leave the Enquire link out where the page already ends in one. */
  hideLink?: boolean;
  className?: string;
}

/**
 * The standard way to present status-B items: a note that says the homestay is
 * confirming them and that the visitor should ask when enquiring.
 */
export function AskUs({
  title = 'Ask us when you enquire',
  children,
  hideLink = false,
  className,
}: AskUsProps) {
  return (
    <aside className={clsx('site-ask', className)}>
      <MessageCircleQuestion className="site-ask__icon" aria-hidden="true" />
      <div className="site-ask__body">
        <p className="site-ask__title">{title}</p>
        <div className="site-ask__text">{children}</div>
        {hideLink ? null : (
          <ButtonLink href={site.enquire.href} variant="quiet" size="sm">
            {site.enquire.label}
          </ButtonLink>
        )}
      </div>
    </aside>
  );
}
