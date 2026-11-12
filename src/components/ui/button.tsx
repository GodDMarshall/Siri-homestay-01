import clsx from 'clsx';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { Spinner } from './spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonStyleProps {
  /** primary: the one main action of a view. secondary: everything else. quiet: a text action. */
  variant?: ButtonVariant;
  /** sm 44 px, md 48 px, lg 56 px tall. */
  size?: ButtonSize;
  /** Fill the width of the container. */
  block?: boolean;
}

/** Class names of a button, for the rare element that cannot be one of the components below. */
export function buttonClassName({
  variant = 'primary',
  size = 'md',
  block = false,
  className,
}: ButtonStyleProps & { className?: string } = {}): string {
  return clsx(
    'ui-btn',
    `ui-btn--${variant}`,
    size !== 'md' && `ui-btn--${size}`,
    block && 'ui-btn--block',
    className,
  );
}

export interface ButtonProps extends ButtonStyleProps, ComponentProps<'button'> {
  /** Shows a spinner, sets aria-busy and blocks further presses. */
  loading?: boolean;
  /** Replaces the label while loading, e.g. "Sending". */
  loadingLabel?: ReactNode;
}

export function Button({
  variant,
  size,
  block,
  loading = false,
  loadingLabel,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClassName({ variant, size, block, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-loading={loading ? '' : undefined}
    >
      {loading ? <Spinner /> : null}
      {loading && loadingLabel ? loadingLabel : children}
    </button>
  );
}

export interface ButtonLinkProps extends ButtonStyleProps, Omit<ComponentProps<'a'>, 'href'> {
  href: string;
  /** Ask the router to fetch the destination ahead of the click (production only). */
  prefetch?: boolean;
}

const EXTERNAL_HREF = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** A link that looks like a button. Internal paths go through the router; anything else is a plain anchor. */
export function ButtonLink({
  href,
  variant,
  size,
  block,
  prefetch,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  const classes = buttonClassName({ variant, size, block, className });
  if (EXTERNAL_HREF.test(href)) {
    const opensNewTab = rest.target === '_blank';
    return (
      <a
        {...rest}
        href={href}
        className={classes}
        rel={opensNewTab ? (rest.rel ?? 'noopener noreferrer') : rest.rel}
      >
        {children}
      </a>
    );
  }
  return (
    <Link {...rest} href={href} prefetch={prefetch} className={classes}>
      {children}
    </Link>
  );
}
