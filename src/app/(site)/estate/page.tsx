import clsx from 'clsx';
import { OnwardLinks } from '@/components/content/onward-links';
import { PhotoBand } from '@/components/content/photo-band';
import { PhotoSet } from '@/components/content/photo-set';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { EnquireBand } from '@/components/site/enquire-band';
import { FactList, StatGrid } from '@/components/site/facts';
import { JsonLd } from '@/components/site/json-ld';
import { PageHero } from '@/components/site/page-hero';
import { PhotoFigure } from '@/components/site/photo-figure';
import { ButtonLink, Eyebrow, Heading, Section } from '@/components/ui';
import {
  estateAtAGlance,
  estateFactGroups,
  estateIntro,
  getEstateFact,
  settingStatements,
  type EstateFact,
} from '@/content/facts';
import { isMediaId, type MediaId } from '@/content/media';
import { site } from '@/content/site';
import { breadcrumbJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const PATH = '/estate';
const trail = trailTo(PATH);

export const metadata = pageMetadata({
  title: trail[1]?.name,
  description: estateIntro.lead,
  path: PATH,
});

/**
 * A row of figures shares one grid of equal columns, one column to a photograph, so
 * a pair under one caption and a single photograph beside it come out the same size.
 */
const ROW_COLUMNS = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3'] as const;
const FIGURE_SPAN = ['', 'lg:col-span-1', 'lg:col-span-2', 'lg:col-span-3'] as const;

/** A fact's photographs with the caption the content gives them. */
interface FactPhotographs {
  id: string;
  ids: MediaId[];
  caption: string;
}

function photographsOf(facts: readonly EstateFact[]): FactPhotographs[] {
  return facts.flatMap((fact) => {
    const ids = (fact.mediaIds ?? []).filter(isMediaId);
    return ids.length > 0 && fact.mediaCaption
      ? [{ id: fact.id, ids, caption: fact.mediaCaption }]
      : [];
  });
}

export default function EstatePage() {
  const walkThrough = site.nav.find((item) => item.href === '/explore');

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />

      <PageHero
        eyebrow={estateIntro.eyebrow}
        title={estateIntro.heading}
        lead={estateIntro.lead}
        breadcrumbs={toCrumbs(trail)}
      >
        <ButtonLink href={site.enquire.href}>{site.enquire.label}</ButtonLink>
        {walkThrough ? (
          <ButtonLink href={walkThrough.href} variant="secondary">
            {walkThrough.label}
          </ButtonLink>
        ) : null}
      </PageHero>

      <PhotoBand id="ext-wide-day" priority />

      <Section spacing="sm">
        <StatGrid items={estateAtAGlance} label="The estate at a glance" />
      </Section>

      {estateFactGroups.map((group, index) => {
        const facts = group.factIds.flatMap((id) => {
          const fact = getEstateFact(id);
          return fact ? [fact] : [];
        });
        const photographs = photographsOf(facts);
        const photographCount = photographs.reduce((sum, set) => sum + set.ids.length, 0);
        const headingId = `estate-${group.id}`;

        return (
          <section
            key={group.id}
            aria-labelledby={headingId}
            className={index === 0 ? 'pb-section-sm' : 'section-y-sm border-t border-line'}
          >
            <div className="shell">
              <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
                <Heading
                  level={2}
                  size="md"
                  id={headingId}
                  className="lg:sticky lg:top-28 lg:self-start"
                >
                  {group.heading}
                </Heading>
                <FactList items={facts} />
              </div>
              {photographs.length > 0 ? (
                <div
                  className={clsx(
                    'mt-10 grid gap-x-4 gap-y-8 lg:mt-14',
                    ROW_COLUMNS[photographCount],
                  )}
                >
                  {photographs.map((set) => {
                    const [only] = set.ids;
                    return set.ids.length === 1 && only ? (
                      <PhotoFigure
                        key={set.id}
                        id={only}
                        aspect="3/2"
                        caption={set.caption}
                        sizes="(min-width: 64rem) 34vw, 100vw"
                        className={FIGURE_SPAN[1]}
                      />
                    ) : (
                      <PhotoSet
                        key={set.id}
                        ids={set.ids}
                        caption={set.caption}
                        aspect={photographs.length > 1 ? '3/2' : '4/3'}
                        sizes={
                          photographCount > 2
                            ? '(min-width: 64rem) 34vw, (min-width: 40rem) 50vw, 100vw'
                            : '(min-width: 40rem) 50vw, 100vw'
                        }
                        className={FIGURE_SPAN[set.ids.length]}
                      />
                    );
                  })}
                </div>
              ) : null}
            </div>
          </section>
        );
      })}

      <section aria-labelledby="estate-setting" className="surface-night">
        <PhotoBand id="ext-villa-dusk" />
        <div className="shell section-y-sm">
          <div className="flex flex-col items-start gap-4">
            <Eyebrow>
              {site.address.locality}, {site.address.district}
            </Eyebrow>
            <Heading level={2} id="estate-setting">
              The setting
            </Heading>
          </div>
          <ul className="mt-10 grid gap-x-12 md:grid-cols-2 lg:mt-14 lg:grid-cols-3">
            {settingStatements.map((statement) => (
              <li key={statement.id} className="border-t border-line py-6">
                <Heading level={3}>{statement.heading}</Heading>
                <p className="mt-3 max-w-[46ch] text-ink-muted">{statement.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section spacing="sm">
        <OnwardLinks to={['stay', 'experiences', 'location']} />
      </Section>

      <EnquireBand />
    </>
  );
}
