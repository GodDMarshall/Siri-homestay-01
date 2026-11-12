import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Eyebrow, Heading, Lead, type HeadingSize } from '@/components/ui/heading';

export interface SectionIntroProps {
  /** The section's heading, in sentence case. */
  title: ReactNode;
  /** Id of the heading, so the section can be named by it (`aria-labelledby`). */
  id?: string;
  eyebrow?: ReactNode;
  lead?: ReactNode;
  level?: 2 | 3;
  size?: HeadingSize;
  className?: string;
}

/** The opening of a section on a reading page: eyebrow, heading and one paragraph. */
export function SectionIntro({
  title,
  id,
  eyebrow,
  lead,
  level = 2,
  size,
  className,
}: SectionIntroProps) {
  return (
    <div className={clsx('flex flex-col items-start gap-4', className)}>
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      <Heading level={level} size={size} id={id}>
        {title}
      </Heading>
      {lead ? <Lead>{lead}</Lead> : null}
    </div>
  );
}
