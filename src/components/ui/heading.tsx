import clsx from 'clsx';
import type { ComponentProps, ReactNode } from 'react';

export type HeadingLevel = 1 | 2 | 3 | 4;
export type HeadingSize = 'display' | 'xl' | 'lg' | 'md' | 'sm' | 'xs';

const DEFAULT_SIZE: Record<HeadingLevel, HeadingSize> = { 1: 'xl', 2: 'lg', 3: 'sm', 4: 'xs' };

export interface HeadingProps extends ComponentProps<'h2'> {
  /** The place in the document outline. Chosen for meaning, never for size. */
  level: HeadingLevel;
  /** The visual size, when it should differ from the level's default. */
  size?: HeadingSize;
}

/** A heading in Fraunces. Write it in sentence case. */
export function Heading({ level, size, className, ...rest }: HeadingProps) {
  const Tag = `h${level}` as const;
  return (
    <Tag
      {...rest}
      className={clsx('ui-heading', `ui-heading--${size ?? DEFAULT_SIZE[level]}`, className)}
    />
  );
}

/** The roof line with its upturned eave: the small mark that opens an eyebrow. */
export function EaveMark({ className }: { className?: string }) {
  return (
    <svg
      className={clsx('ui-eave', className)}
      viewBox="0 0 28 8"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M0 6.75h19.5c3.6 0 6-1.9 7.6-6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export interface EyebrowProps extends ComponentProps<'p'> {
  /** Hide the eave mark, for eyebrows inside small components. */
  plain?: boolean;
  children: ReactNode;
}

/** The short label above a heading. Typed in sentence case; the capitals are styling. */
export function Eyebrow({ plain = false, className, children, ...rest }: EyebrowProps) {
  return (
    <p {...rest} className={clsx('ui-eyebrow', className)}>
      {plain ? null : <EaveMark />}
      {children}
    </p>
  );
}

/** The opening paragraph under a heading. */
export function Lead({ className, ...rest }: ComponentProps<'p'>) {
  return <p {...rest} className={clsx('ui-lead', className)} />;
}
