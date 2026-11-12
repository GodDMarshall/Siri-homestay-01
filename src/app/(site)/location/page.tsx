import { Car, ExternalLink, Phone } from 'lucide-react';
import { OnwardLinks } from '@/components/content/onward-links';
import { RoadSketch } from '@/components/content/road-sketch';
import { SectionIntro } from '@/components/content/section-intro';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { AskUs, AskUsBadge } from '@/components/site/ask-us';
import { EnquireBand } from '@/components/site/enquire-band';
import { JsonLd } from '@/components/site/json-ld';
import { PhotoFigure } from '@/components/site/photo-figure';
import {
  Badge,
  Breadcrumbs,
  ButtonLink,
  Card,
  Eyebrow,
  Heading,
  Lead,
  Section,
} from '@/components/ui';
import { askUsLabel, practicalComforts } from '@/content/experiences';
import { address, directions, locationIntro, mapsLink, nearbyPlaces } from '@/content/location';
import { site } from '@/content/site';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/location';
const trail = trailTo(PATH);

export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: locationIntro.lead,
  path: PATH,
});

export default function LocationPage() {
  const parking = practicalComforts.items.find((item) => item.id === 'parking');

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      {/* The page hero's own frame, with the sketch where its photograph would be. */}
      <header className="site-page-hero site-page-hero--photo">
        <div className="site-page-hero__inner shell lg:items-center">
          <div className="site-page-hero__text">
            <Breadcrumbs items={toCrumbs(trail)} className="site-page-hero__crumbs" />
            <Eyebrow>{locationIntro.eyebrow}</Eyebrow>
            <Heading level={1}>{locationIntro.heading}</Heading>
            <Lead>{locationIntro.lead}</Lead>
          </div>
          <RoadSketch bleed />
        </div>
      </header>

      <section aria-labelledby="directions" className="section-y-sm border-t border-line">
        <div className="shell grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div>
            <SectionIntro id="directions" title={directions.heading} lead={directions.intro} />
            <ol aria-labelledby="directions" className="mt-8 border-b border-line">
              {directions.steps.map((step, index) => (
                <li
                  key={step.id}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-baseline gap-x-4 border-t border-line py-5 sm:grid-cols-[3.5rem_minmax(0,1fr)]"
                >
                  <span aria-hidden="true" className="font-display text-3xl text-terracotta-700">
                    {index + 1}
                  </span>
                  <span className="max-w-[56ch] text-lg">{step.text}</span>
                </li>
              ))}
            </ol>
            <ul className="mt-6 grid max-w-[60ch] list-disc gap-2 pl-5 text-ink-muted marker:text-tile">
              {directions.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            <ul className="mt-4 flex flex-wrap gap-x-8 gap-y-1">
              {site.contact.phones.map((phone) => (
                <li key={phone.tel}>
                  <ButtonLink href={`tel:${phone.tel}`} variant="quiet" size="sm">
                    <Phone aria-hidden="true" />
                    {phone.display}
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </div>

          <Card tone="raised" padding="lg" className="gap-5">
            <Heading level={2} size="sm">
              {address.heading}
            </Heading>
            <address className="font-display text-xl leading-snug">
              {address.lines.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
            <p className="text-sm text-ink-muted">{address.spellingNote}</p>
            <div className="mt-2 flex flex-col items-start gap-3 border-t border-line pt-6">
              <ButtonLink href={mapsLink.href} variant="secondary" target="_blank">
                {mapsLink.label}
                <ExternalLink aria-hidden="true" />
                <span className="sr-only"> (opens another website in a new tab)</span>
              </ButtonLink>
              <p className="text-xs text-ink-subtle">Opens another website in a new tab.</p>
              <p className="text-sm text-ink-muted">{mapsLink.note}</p>
            </div>
          </Card>
        </div>
      </section>

      {parking ? (
        <section
          id="arriving"
          aria-labelledby="arriving-title"
          className="section-y-sm border-t border-line"
        >
          <div className="shell grid items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
            <SectionIntro
              id="arriving-title"
              eyebrow="Arriving"
              title={parking.title}
              lead={parking.text}
            />
            <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2">
              <PhotoFigure
                id="parking-a"
                sizes="(min-width: 64rem) 32vw, (min-width: 40rem) 50vw, 100vw"
              />
              <PhotoFigure
                id="parking-b"
                sizes="(min-width: 64rem) 32vw, (min-width: 40rem) 50vw, 100vw"
              />
            </div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="nearby" className="section-y-sm border-t border-line">
        <div className="shell">
          <SectionIntro id="nearby" title={nearbyPlaces.heading} />
          <AskUs className="mt-8">{nearbyPlaces.intro}</AskUs>
          <ul className="mt-10 grid gap-x-12 md:grid-cols-2 lg:grid-cols-3">
            {nearbyPlaces.places.map((place) => (
              <li
                key={place.id}
                className="flex flex-col items-start gap-3 border-t border-line py-6"
              >
                {place.status === 'B' ? (
                  <AskUsBadge label={askUsLabel} />
                ) : place.travelNote ? (
                  <Badge tone="success">
                    <Car aria-hidden="true" />
                    {place.travelNote}
                  </Badge>
                ) : null}
                <Heading level={3}>{place.name}</Heading>
                <p className="max-w-[48ch] text-ink-muted">{place.description}</p>
                {place.elevation ? (
                  <p className="mt-auto flex items-baseline gap-3 pt-2">
                    <span className="font-display text-2xl">{place.elevation}</span>
                    <span className="text-2xs font-bold tracking-caps text-ink-muted uppercase">
                      Height
                    </span>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section spacing="sm" className="border-t border-line">
        <OnwardLinks to={['stay', 'experiences', 'contact']} />
      </Section>

      <EnquireBand />
    </>
  );
}
