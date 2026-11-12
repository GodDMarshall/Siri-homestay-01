import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Breadcrumbs, type Crumb } from '@/components/ui/breadcrumbs';
import { Eyebrow, Heading, Lead } from '@/components/ui/heading';
import type { MediaId } from '@/content/media';
import { PhotoFigure } from './photo-figure';

export interface PageHeroProps {
  /** The page's h1, in sentence case. */
  title: ReactNode;
  eyebrow?: ReactNode;
  lead?: ReactNode;
  /** A photograph beside the title. It loads with priority, being at the top of the page. */
  photoId?: MediaId;
  /** Replaces the photograph's catalogue caption. */
  photoCaption?: ReactNode;
  /** The trail from the home page, ending with this page. */
  breadcrumbs?: readonly Crumb[];
  /** Actions under the lead, such as an Enquire button. */
  children?: ReactNode;
  className?: string;
}

/** The opening of a reading page: where you are, the title, a lead and, optionally, one photograph. */
export function PageHero({
  title,
  eyebrow,
  lead,
  photoId,
  photoCaption,
  breadcrumbs,
  children,
  className,
}: PageHeroProps) {
  return (
    <header className={clsx('site-page-hero', photoId && 'site-page-hero--photo', className)}>
      <div className="site-page-hero__inner shell">
        <div className="site-page-hero__text">
          {breadcrumbs ? (
            <Breadcrumbs items={breadcrumbs} className="site-page-hero__crumbs" />
          ) : null}
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <Heading level={1}>{title}</Heading>
          {lead ? <Lead>{lead}</Lead> : null}
          {children ? <div className="site-page-hero__actions">{children}</div> : null}
        </div>
        {photoId ? (
          <PhotoFigure
            id={photoId}
            caption={photoCaption}
            aspect="4/3"
            sizes="(min-width: 64rem) 52vw, 100vw"
            priority
            className="site-page-hero__photo"
          />
        ) : null}
      </div>
    </header>
  );
}
