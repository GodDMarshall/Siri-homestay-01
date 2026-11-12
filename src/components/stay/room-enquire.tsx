import { ButtonLink } from '@/components/ui/button';
import { Eyebrow, Heading } from '@/components/ui/heading';
import { roomEnquiryNote, type RoomJourney } from '@/content/rooms';
import { site } from '@/content/site';
import { roomEnquiryHref } from './journey';
import styles from './room.module.css';

export interface RoomEnquireProps {
  room: RoomJourney;
}

/**
 * The call to enquire from a room journey. The link carries the room the visitor was looking at;
 * the words say what that means: a note for the homestay, not the booking of a particular villa.
 */
export function RoomEnquire({ room }: RoomEnquireProps) {
  const headingId = `${room.slug}-enquire`;

  return (
    <section className="site-enquire-band surface-night" aria-labelledby={headingId}>
      <div className="site-enquire-band__inner shell">
        <div className="site-enquire-band__text">
          <Eyebrow>{site.enquire.label}</Eyebrow>
          <Heading level={2} size="lg" id={headingId}>
            Tell us your dates
          </Heading>
          <p className="site-enquire-band__lead">{roomEnquiryNote}</p>
        </div>
        <div className={styles.enquireActions}>
          <ButtonLink href={roomEnquiryHref(room.slug)} size="lg">
            {site.enquire.label}
          </ButtonLink>
          <ul className={styles.enquirePhones} role="list" aria-label="Or call us">
            {site.contact.phones.map((phone) => (
              <li key={phone.tel}>
                <a href={`tel:${phone.tel}`} className={styles.enquirePhone}>
                  <span className={styles.enquirePhoneLabel}>Call</span>
                  {phone.display}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
