import clsx from 'clsx';
import type { ComponentProps } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'error';

export interface BadgeProps extends ComponentProps<'span'> {
  tone?: BadgeTone;
}

/** A status label: "New", "Confirmed", "Ask us". Never the only carrier of meaning: it has text. */
export function Badge({ tone = 'neutral', className, ...rest }: BadgeProps) {
  return (
    <span
      {...rest}
      className={clsx('ui-badge', tone !== 'neutral' && `ui-badge--${tone}`, className)}
    />
  );
}

/** A descriptive label, such as a photograph's subject. */
export function Tag({ className, ...rest }: ComponentProps<'span'>) {
  return <span {...rest} className={clsx('ui-tag', className)} />;
}

export interface TagButtonProps extends Omit<ComponentProps<'button'>, 'aria-pressed'> {
  /** Whether the filter this tag stands for is on. */
  pressed: boolean;
}

/** A tag that toggles, for filters. Its state is announced through aria-pressed. */
export function TagButton({ pressed, className, type = 'button', ...rest }: TagButtonProps) {
  return (
    <button {...rest} type={type} aria-pressed={pressed} className={clsx('ui-tag', className)} />
  );
}
