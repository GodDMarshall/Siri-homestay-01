import { GalleryFilter } from '@/components/content/gallery-filter';
import { GalleryGrid } from '@/components/content/gallery-grid';
import { GalleryLightbox } from '@/components/content/gallery-lightbox';
import {
  GALLERY_PATH,
  TAG_PARAM,
  galleryGroups,
  gallerySlides,
  gallerySummary,
  parseTagParam,
  tagFilters,
} from '@/components/content/gallery';
import { OnwardLinks } from '@/components/content/onward-links';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { EnquireBand } from '@/components/site/enquire-band';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { Section } from '@/components/ui';
import { photographyNote } from '@/content/rooms';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const trail = trailTo(GALLERY_PATH);

const LEAD =
  'Choose a subject or a time of day to narrow the set. Open any photograph to see it larger.';

// A filtered view is the same page, so every ?tag= address names /gallery as its canonical one.
export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: `Every photograph on this website, by subject and by time of day. ${photographyNote}`,
  path: GALLERY_PATH,
});

export default async function GalleryPage({ searchParams }: PageProps<'/gallery'>) {
  const active = parseTagParam((await searchParams)[TAG_PARAM]);
  const groups = galleryGroups(active);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <PageHero
        eyebrow={trail[1]?.name}
        title="The homestay in photographs"
        lead={
          <>
            {LEAD} {photographyNote}
          </>
        }
        breadcrumbs={toCrumbs(trail)}
        className="pb-8"
      />

      <Section spacing="none" className="pb-section-sm">
        <GalleryFilter filters={tagFilters(active)} summary={gallerySummary(active)} />
        <div className="mt-10 lg:mt-14">
          <GalleryLightbox slides={gallerySlides(groups)}>
            <GalleryGrid groups={groups} />
          </GalleryLightbox>
        </div>
      </Section>

      <Section spacing="sm" className="border-t border-line">
        <OnwardLinks to={['explore', 'stay', 'estate']} />
      </Section>

      <EnquireBand />
    </>
  );
}
