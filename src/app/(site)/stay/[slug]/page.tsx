import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { toCrumbs } from '@/components/content/trail';
import { JsonLd } from '@/components/site/json-ld';
import { HEADER_OVERLAY } from '@/components/site/site-header';
import { journeyParts, roomHref } from '@/components/stay/journey';
import { RoomBathroom } from '@/components/stay/room-bathroom';
import { RoomDetails } from '@/components/stay/room-details';
import { RoomDoorway } from '@/components/stay/room-doorway';
import { RoomEnquire } from '@/components/stay/room-enquire';
import { RoomGallery } from '@/components/stay/room-gallery';
import { RoomHero } from '@/components/stay/room-hero';
import { RoomOnward } from '@/components/stay/room-onward';
import { RoomViews } from '@/components/stay/room-views';
import styles from '@/components/stay/room.module.css';
import { getRoomJourney, villasOverview, type RoomJourney } from '@/content/rooms';
import { breadcrumbJsonLd, type BreadcrumbInput } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

function trailOf(room: RoomJourney): BreadcrumbInput[] {
  return [
    { name: 'Home', path: '/' },
    { name: villasOverview.eyebrow, path: '/stay' },
    { name: room.title, path: roomHref(room.slug) },
  ];
}

export async function generateMetadata({ params }: PageProps<'/stay/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const room = getRoomJourney(slug);
  if (!room) return {};
  return pageMetadata({
    title: room.title,
    description: room.summary,
    path: roomHref(room.slug),
    imageId: room.hero,
  });
}

/**
 * A room journey: the bed photograph first (the doorway transition lands on it), then the
 * doorway, the other views of the room, the bathroom, the photographs, what the room has and how
 * to enquire. Nothing here reads the database.
 */
export default async function RoomJourneyPage({ params }: PageProps<'/stay/[slug]'>) {
  const { slug } = await params;
  const room = getRoomJourney(slug);
  if (!room) notFound();

  const trail = trailOf(room);
  const parts = journeyParts(room);

  return (
    // Keyed by room: going from one journey to the next starts the page afresh.
    <article key={room.slug} aria-labelledby={`${room.slug}-title`}>
      <JsonLd data={breadcrumbJsonLd(trail)} />
      <div {...HEADER_OVERLAY} className="relative">
        <a href="#details" className={styles.skip}>
          Skip the walk through the room
        </a>
        <RoomHero room={room} bed={parts.bed} breadcrumbs={toCrumbs(trail)} />
      </div>
      <RoomDoorway room={room} beat={parts.door} />
      <RoomViews views={parts.views} />
      <div className="surface-day">
        <RoomBathroom room={room} beat={parts.bathroom} />
        <RoomGallery room={room} />
        <RoomDetails room={room} />
      </div>
      <RoomEnquire room={room} />
      <RoomOnward room={room} />
    </article>
  );
}
