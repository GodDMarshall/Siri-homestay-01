import clsx from 'clsx';
import type { ComponentProps, ElementType } from 'react';

export type CardTone = 'outline' | 'raised' | 'plain';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends ComponentProps<'div'> {
  /** outline: a bordered panel. raised: lifted with a shadow. plain: only a rule above. */
  tone?: CardTone;
  padding?: CardPadding;
  /**
   * Lifts on hover and shows focus. Use with one link inside that carries the
   * `link-cover` class, so the whole card is a single target.
   */
  interactive?: boolean;
  as?: ElementType;
}

export function Card({
  tone = 'outline',
  padding = 'md',
  interactive = false,
  as: Tag = 'div',
  className,
  ...rest
}: CardProps) {
  return (
    <Tag
      {...rest}
      className={clsx(
        'ui-card',
        tone !== 'outline' && `ui-card--${tone}`,
        padding !== 'none' && `ui-card--pad-${padding}`,
        interactive && 'ui-card--interactive',
        className,
      )}
    />
  );
}
