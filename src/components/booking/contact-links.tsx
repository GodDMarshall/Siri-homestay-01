import clsx from 'clsx';
import { Phone } from 'lucide-react';
import { site } from '@/content/site';
import styles from './booking.module.css';

/** The homestay's phone numbers as a row of tel: links, each a full-height target. */
export function PhoneLinks({ className }: { className?: string }) {
  return (
    <span className={clsx(styles.contactLinks, className)}>
      {site.contact.phones.map((phone) => (
        <a key={phone.tel} href={`tel:${phone.tel}`}>
          <Phone aria-hidden="true" />
          {phone.display}
        </a>
      ))}
    </span>
  );
}
