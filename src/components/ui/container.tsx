import clsx from 'clsx';
import type { ComponentProps, ElementType } from 'react';

export type ContainerSize = 'reading' | 'page' | 'wide';

const SIZE_CLASS: Record<ContainerSize, string> = {
  reading: 'shell-reading',
  page: 'shell',
  wide: 'shell-wide',
};

export interface ContainerProps extends ComponentProps<'div'> {
  /** reading: about 68 characters. page: the standard column. wide: photographs and the header. */
  size?: ContainerSize;
  as?: ElementType;
}

/** Centres content and applies the fluid page gutter. */
export function Container({ size = 'page', as: Tag = 'div', className, ...rest }: ContainerProps) {
  return <Tag {...rest} className={clsx(SIZE_CLASS[size], className)} />;
}
