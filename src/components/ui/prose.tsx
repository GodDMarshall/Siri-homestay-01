import clsx from 'clsx';
import type { ComponentProps } from 'react';

/** Running text for reading pages: styles the headings, paragraphs, lists and links inside it. */
export function Prose({ className, ...rest }: ComponentProps<'div'>) {
  return <div {...rest} className={clsx('ui-prose', className)} />;
}
