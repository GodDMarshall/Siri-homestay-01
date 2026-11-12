import clsx from 'clsx';
import type { ComponentProps, ElementType } from 'react';
import { Container, type ContainerSize } from './container';

export type SectionSurface = 'day' | 'night';
export type SectionSpacing = 'none' | 'sm' | 'lg';

export interface SectionProps extends ComponentProps<'section'> {
  /** Switches the surface for everything inside. Omit to stay on the surrounding one. */
  surface?: SectionSurface;
  /** Vertical rhythm: lg between chapters of a page, sm between related blocks. */
  spacing?: SectionSpacing;
  /** Width of the inner container, or false to lay the content out edge to edge. */
  container?: ContainerSize | false;
  as?: ElementType;
}

const SPACING_CLASS: Record<SectionSpacing, string | false> = {
  none: false,
  sm: 'section-y-sm',
  lg: 'section-y',
};

/** A chapter of a page: surface, vertical rhythm and a container in one element. */
export function Section({
  surface,
  spacing = 'lg',
  container = 'page',
  as: Tag = 'section',
  className,
  children,
  ...rest
}: SectionProps) {
  return (
    <Tag
      {...rest}
      className={clsx(surface && `surface-${surface}`, SPACING_CLASS[spacing], className)}
    >
      {container ? <Container size={container}>{children}</Container> : children}
    </Tag>
  );
}
