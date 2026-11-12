import clsx from 'clsx';
import { Mail, Phone } from 'lucide-react';
import { mailtoHref, telHref } from '@/lib/admin/format';

export interface GuestContactProps {
  /** As the guest gave them. Either may be missing. */
  phone?: string | null;
  email?: string | null;
  /** `stacked`: one under the other. `inline`: side by side where there is room. */
  layout?: 'stacked' | 'inline';
  className?: string;
}

/**
 * A guest's phone number and email address as links that dial and write. A
 * number that cannot be dialled as written is shown as plain text. Each link is
 * at least 44 px tall, for a thumb.
 */
export function GuestContact({ phone, email, layout = 'stacked', className }: GuestContactProps) {
  const tel = telHref(phone);
  const mailto = mailtoHref(email);
  const linkClass =
    'link inline-flex min-h-11 items-center gap-2 [overflow-wrap:anywhere] whitespace-normal';

  if (!phone && !email) {
    return <span className={clsx('text-ink-subtle', className)}>No contact details recorded</span>;
  }

  return (
    <span
      className={clsx(
        'flex',
        layout === 'inline' ? 'flex-wrap items-center gap-x-5' : 'flex-col items-start',
        className,
      )}
    >
      {phone ? (
        tel ? (
          <a className={linkClass} href={tel}>
            <Phone className="size-4 flex-none" aria-hidden="true" />
            <span>
              <span className="sr-only">Call </span>
              {phone}
            </span>
          </a>
        ) : (
          <span className="inline-flex min-h-11 items-center gap-2">
            <Phone className="size-4 flex-none text-ink-subtle" aria-hidden="true" />
            <span>
              <span className="sr-only">Phone: </span>
              {phone}
            </span>
          </span>
        )
      ) : null}
      {email ? (
        mailto ? (
          <a className={linkClass} href={mailto}>
            <Mail className="size-4 flex-none" aria-hidden="true" />
            <span>
              <span className="sr-only">Email </span>
              {email}
            </span>
          </a>
        ) : (
          <span className="inline-flex min-h-11 items-center gap-2">
            <Mail className="size-4 flex-none text-ink-subtle" aria-hidden="true" />
            <span>
              <span className="sr-only">Email: </span>
              {email}
            </span>
          </span>
        )
      ) : null}
    </span>
  );
}
