import Link from 'next/link';
import { ExperienceEntry, ExperienceList } from '@/components/content/experience-list';
import { OnwardLinks } from '@/components/content/onward-links';
import { SectionIntro } from '@/components/content/section-intro';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { AskUs } from '@/components/site/ask-us';
import { EnquireBand } from '@/components/site/enquire-band';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { PhotoFigure } from '@/components/site/photo-figure';
import { ButtonLink, Section } from '@/components/ui';
import {
  askUsNote,
  experiencesIntro,
  food,
  lawnEvenings,
  practicalComforts,
  thingsToDo,
} from '@/content/experiences';
import { site } from '@/content/site';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/experiences';
const trail = trailTo(PATH);

export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: experiencesIntro.lead,
  path: PATH,
});

/** The item whose evidence is two of the room photographs: it gets a row of its own. */
const ROOM_PHOTOGRAPH_ITEM = 'tv';
/** The parking photographs are on the location page, under arriving. */
const PARKING_ITEM = 'parking';

export default function ExperiencesPage() {
  const activities = thingsToDo.items.filter((item) => item.id !== ROOM_PHOTOGRAPH_ITEM);
  const inTheRooms = thingsToDo.items.find((item) => item.id === ROOM_PHOTOGRAPH_ITEM);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <PageHero
        eyebrow={experiencesIntro.eyebrow}
        title={experiencesIntro.heading}
        lead={experiencesIntro.lead}
        photoId="lawn-day"
        breadcrumbs={toCrumbs(trail)}
      >
        <ButtonLink href={site.enquire.href}>{site.enquire.label}</ButtonLink>
      </PageHero>

      <Section spacing="none" className="pb-section-sm">
        <AskUs hideLink>{askUsNote}</AskUs>
      </Section>

      <section aria-labelledby={`section-${food.id}`} className="section-y-sm border-t border-line">
        <div className="shell grid items-start gap-x-16 gap-y-10 lg:grid-cols-2">
          <PhotoFigure
            id="dining"
            sizes="(min-width: 64rem) 46vw, 100vw"
            className="lg:sticky lg:top-28"
          />
          <div>
            <SectionIntro id={`section-${food.id}`} title={food.heading} lead={food.intro} />
            <ExperienceList items={food.items} className="mt-8" />
          </div>
        </div>
      </section>

      <section
        aria-labelledby={`section-${thingsToDo.id}`}
        className="section-y-sm border-t border-line"
      >
        <div className="shell">
          <SectionIntro
            id={`section-${thingsToDo.id}`}
            title={thingsToDo.heading}
            lead={thingsToDo.intro}
          />
          <ExperienceList items={activities} columns={3} className="mt-10" />
          {inTheRooms ? (
            <div className="mt-6 grid items-start gap-x-16 gap-y-8 border-t border-line pt-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
              <ExperienceEntry item={inTheRooms} as="div" className="border-t-0 py-0" />
              <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2">
                <PhotoFigure
                  id="garden-door-view"
                  aspect="3/2"
                  sizes="(min-width: 64rem) 32vw, (min-width: 40rem) 50vw, 100vw"
                />
                <PhotoFigure
                  id="rose-door-view"
                  aspect="3/2"
                  sizes="(min-width: 64rem) 32vw, (min-width: 40rem) 50vw, 100vw"
                />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section
        aria-labelledby={`section-${lawnEvenings.id}`}
        className="surface-night section-y-sm"
      >
        <div className="shell grid items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <SectionIntro
              id={`section-${lawnEvenings.id}`}
              title={lawnEvenings.heading}
              lead={lawnEvenings.intro}
            />
            <ExperienceList items={lawnEvenings.items} className="mt-8" />
          </div>
          <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2">
            <PhotoFigure
              id="lawn-night"
              sizes="(min-width: 64rem) 28vw, (min-width: 40rem) 50vw, 100vw"
            />
            <PhotoFigure
              id="lawn-parasol"
              sizes="(min-width: 64rem) 28vw, (min-width: 40rem) 50vw, 100vw"
              className="sm:mt-16"
            />
          </div>
        </div>
      </section>

      <section aria-labelledby={`section-${practicalComforts.id}`} className="section-y-sm">
        <div className="shell">
          <SectionIntro
            id={`section-${practicalComforts.id}`}
            title={practicalComforts.heading}
            lead={practicalComforts.intro}
          />
          <ul className="mt-10 grid gap-x-12 md:grid-cols-3">
            {practicalComforts.items.map((item) => (
              <ExperienceEntry key={item.id} item={item}>
                {item.id === PARKING_ITEM ? (
                  <Link
                    href="/location#arriving"
                    className="link inline-flex min-h-11 items-center text-sm"
                  >
                    See the parking court
                  </Link>
                ) : null}
              </ExperienceEntry>
            ))}
          </ul>
        </div>
      </section>

      <Section spacing="sm" className="border-t border-line">
        <OnwardLinks to={['stay', 'location', 'gallery']} />
      </Section>

      <EnquireBand />
    </>
  );
}
