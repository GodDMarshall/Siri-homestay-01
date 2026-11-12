import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

const ICON: Record<NoticeTone, typeof Info> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
};

export interface NoticeProps extends Omit<ComponentProps<'div'>, 'title'> {
  tone?: NoticeTone;
  title?: ReactNode;
  /**
   * Set when the notice appears in response to something the person did (a form
   * result): it is then announced by screen readers. Leave it off for notices that
   * are part of the page from the start.
   */
  live?: boolean;
}

/** A message set apart from the text: information, a result, a warning or an error. */
export function Notice({
  tone = 'info',
  title,
  live = false,
  className,
  children,
  ...rest
}: NoticeProps) {
  const Icon = ICON[tone];
  const role = live ? (tone === 'error' ? 'alert' : 'status') : undefined;
  return (
    <div
      {...rest}
      role={role}
      className={clsx('ui-notice', tone !== 'info' && `ui-notice--${tone}`, className)}
    >
      <Icon className="ui-notice__icon" aria-hidden="true" />
      <div className="ui-notice__body">
        {title ? <p className="ui-notice__title">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}
