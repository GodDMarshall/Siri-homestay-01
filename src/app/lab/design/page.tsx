import clsx from 'clsx';
import { Inbox, Leaf } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AskUs, AskUsBadge } from '@/components/site/ask-us';
import { ContactBlock } from '@/components/site/contact-block';
import { EnquireBand } from '@/components/site/enquire-band';
import { FactList, StatGrid } from '@/components/site/facts';
import { Logo } from '@/components/site/logo';
import { PageHero } from '@/components/site/page-hero';
import { Photo } from '@/components/site/photo';
import { PhotoFigure } from '@/components/site/photo-figure';
import { SiteFooter } from '@/components/site/site-footer';
import { JsonLd } from '@/components/site/json-ld';
import { HEADER_OVERLAY, SiteHeader } from '@/components/site/site-header';
import {
  Badge,
  Breadcrumbs,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  DateField,
  DialogDisclosure,
  EmptyState,
  Eyebrow,
  Field,
  Heading,
  Input,
  Lead,
  Notice,
  NumberStepper,
  Pagination,
  Prose,
  Select,
  Skeleton,
  Stat,
  Table,
  Tag,
  Textarea,
  type TableColumn,
} from '@/components/ui';
import {
  AA_TEXT,
  contrastPairs,
  contrastRatio,
  fixedContrastPairs,
  palette,
  resolve,
  surfaces,
  type PaletteToken,
  type SurfaceName,
} from '@/components/ui/tokens';
import { askUsNote } from '@/content/experiences';
import { estateAtAGlance, estateFacts, sourceLabels, type EstateFact } from '@/content/facts';
import { site } from '@/content/site';
import { breadcrumbJsonLd, lodgingBusinessJsonLd } from '@/lib/seo/json-ld';
import { ControlledDialogDemo, LoadingButtonDemo, TagFilterDemo } from './demos';

export const metadata: Metadata = { title: 'Design system' };

const SECTIONS = [
  ['logo', 'Logo'],
  ['colour', 'Colour'],
  ['type', 'Type'],
  ['buttons', 'Buttons'],
  ['forms', 'Forms'],
  ['feedback', 'Feedback'],
  ['data', 'Data'],
  ['photographs', 'Photographs'],
  ['site', 'Site blocks'],
  ['chrome', 'Header and footer'],
] as const;

const FAMILIES = [
  ['forest', 'Forest', 'The ridge and the canopy'],
  ['bamboo', 'Bamboo', 'Culms, and lamplight on them'],
  ['terracotta', 'Terracotta', 'Roof tiles'],
  ['laterite', 'Laterite', 'Red earth'],
  ['plaster', 'Plaster', 'Villa walls and paving stone'],
  ['dusk', 'Dusk', 'The sky after sunset'],
  ['lichen', 'Lichen', 'Green-greys for quiet text'],
] as const;

const TYPE_SCALE = [
  ['6xl', 'Display', 'ui-heading--display', 'Five villas'],
  ['5xl', 'Heading xl', 'ui-heading--xl', 'Five villas on 4.28 acres'],
  ['4xl', 'Heading lg', 'ui-heading--lg', 'Crickets at night, birds in the morning'],
  ['3xl', 'Heading md', 'ui-heading--md', 'Inside a coffee plantation'],
  ['2xl', 'Heading sm', 'ui-heading--sm', 'Pepper, coffee and the Western Ghats'],
  ['xl', 'Heading xs', 'ui-heading--xs', 'Made to feel like family'],
] as const;

const TEXT_SCALE = [
  ['lg', 'text-lg', 'Lead paragraphs'],
  ['base', 'text-base', 'Body text'],
  ['sm', 'text-sm', 'Interface text, captions in forms'],
  ['xs', 'text-xs', 'Hints, photograph captions, the footer base'],
  ['2xs', 'text-2xs', 'Eyebrows and table headings, always in spaced capitals'],
] as const;

const FACT_COLUMNS: ReadonlyArray<TableColumn<EstateFact>> = [
  { key: 'label', header: 'Fact', cell: (fact) => fact.label, rowHeader: true },
  { key: 'value', header: 'Value', cell: (fact) => fact.value },
  { key: 'source', header: 'Source', cell: (fact) => sourceLabels[fact.source] },
  { key: 'status', header: 'Status', cell: (fact) => <Badge tone="success">{fact.status}</Badge> },
];

function familyTokens(family: string): PaletteToken[] {
  return (Object.keys(palette) as PaletteToken[]).filter((token) => token.startsWith(`${family}-`));
}

function ratio(value: number): string {
  return `${value.toFixed(2)}:1`;
}

function LabSection({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="section-y-sm border-t border-line">
      <div className="shell">
        <div className="mb-10 flex flex-col gap-4">
          <Eyebrow>Design system</Eyebrow>
          <Heading level={2} id={`${id}-title`}>
            {title}
          </Heading>
          {intro ? <Lead>{intro}</Lead> : null}
        </div>
        <div className="flex flex-col gap-12">{children}</div>
      </div>
    </section>
  );
}

function Specimen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="font-sans text-2xs font-bold tracking-caps text-ink-muted uppercase">
        {label}
      </h3>
      {children}
    </div>
  );
}

/** The same content on the day surface and on the night surface, side by side. */
function BothSurfaces({ children, stack = false }: { children: ReactNode; stack?: boolean }) {
  return (
    <div className={clsx('grid gap-4', !stack && 'lg:grid-cols-2')}>
      {(['day', 'night'] as const).map((surface) => (
        <div
          key={surface}
          className={clsx(
            'min-w-0 rounded-md border border-line p-6 sm:p-8',
            surface === 'day' ? 'surface-day' : 'surface-night',
          )}
        >
          <p className="mb-6 font-sans text-2xs font-bold tracking-caps text-ink-subtle uppercase">
            {surface}
          </p>
          {children}
        </div>
      ))}
    </div>
  );
}

function Swatch({ token }: { token: PaletteToken }) {
  const hex = palette[token];
  const onPlaster = contrastRatio(hex, palette['plaster-50']);
  const onForest = contrastRatio(hex, palette['forest-950']);
  return (
    <li className="overflow-hidden rounded-sm border border-line bg-raised">
      <div className="h-14" style={{ backgroundColor: hex }} />
      <dl className="px-2 py-1.5 text-2xs leading-snug text-ink-muted">
        <dt className="sr-only">Step</dt>
        <dd className="font-bold text-ink">{token.split('-')[1]}</dd>
        <dt className="sr-only">Hex</dt>
        <dd className="font-mono text-ink">{hex}</dd>
        <dt className="sr-only">Contrast on plaster-50 and on forest-950</dt>
        <dd className="tabular-nums">
          {onPlaster.toFixed(1)} / {onForest.toFixed(1)}
        </dd>
      </dl>
    </li>
  );
}

function ContrastTable({ surface }: { surface: SurfaceName }) {
  const rows = contrastPairs.filter((pair) => pair.surface === surface);
  return (
    <div className={clsx('rounded-md border border-line p-4 sm:p-6', `surface-${surface}`)}>
      <table className="w-full text-left text-xs">
        <caption className="pb-4 text-left font-display text-xl capitalize">
          {surface} surface
        </caption>
        <thead>
          <tr className="text-2xs tracking-caps text-ink-subtle uppercase">
            <th scope="col" className="pb-2 font-bold">
              Sample
            </th>
            <th scope="col" className="pb-2 font-bold">
              Text on ground
            </th>
            <th scope="col" className="pb-2 text-right font-bold">
              Ratio
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((pair) => {
            const foreground = resolve(surface, pair.foreground);
            const background = resolve(surface, pair.background);
            const value = contrastRatio(foreground, background);
            return (
              <tr key={`${pair.foreground}-${pair.background}`} className="border-t border-line">
                <td className="py-1.5 pr-3">
                  {/* Text pairs show letters; borders and rings show only the line itself. */}
                  <span
                    className="inline-flex h-7 min-w-12 items-center justify-center rounded-xs border-2 px-2 font-bold"
                    style={{
                      backgroundColor: background,
                      color: foreground,
                      borderColor: foreground,
                    }}
                  >
                    {pair.minimum === AA_TEXT ? 'Aa' : null}
                  </span>
                </td>
                <td className="py-1.5 pr-3">
                  <span className="font-semibold">{pair.foreground}</span> on {pair.background}
                  <span className="block text-ink-subtle">
                    {surfaces[surface][pair.foreground]} on {surfaces[surface][pair.background]}
                  </span>
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {ratio(value)}
                  <span className="block text-ink-subtle">needs {pair.minimum}:1</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ButtonRows() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="quiet">Quiet</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm">Small</Button>
        <Button>Medium</Button>
        <Button size="lg">Large</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled>Disabled</Button>
        <Button variant="secondary" disabled>
          Disabled
        </Button>
        <Button loading>Loading</Button>
        <Button variant="secondary" loading loadingLabel="Saving">
          Save
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink href={site.enquire.href}>{site.enquire.label}</ButtonLink>
        <ButtonLink href={site.mapsSearchUrl} variant="secondary" target="_blank">
          Open in Maps
        </ButtonLink>
      </div>
    </div>
  );
}

function FormSample({ idPrefix }: { idPrefix: string }) {
  return (
    <form className="grid gap-6" noValidate>
      <Field label="Your name" id={`${idPrefix}-name`} required>
        <Input name="name" autoComplete="name" defaultValue="" />
      </Field>
      <Field
        label="Email address"
        id={`${idPrefix}-email`}
        hint="We reply to this address."
        error="Enter an email address, for example name@example.com."
      >
        <Input name="email" type="email" autoComplete="email" defaultValue="name@" />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Arriving" id={`${idPrefix}-check-in`}>
          <DateField name="checkIn" min="2026-11-13" max="2027-11-13" />
        </Field>
        <Field label="Leaving" id={`${idPrefix}-check-out`}>
          <DateField name="checkOut" min="2026-11-14" max="2027-11-14" />
        </Field>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Adults" id={`${idPrefix}-adults`}>
          <NumberStepper name="adults" itemLabel="adults" defaultValue={2} min={1} max={40} />
        </Field>
        <Field label="Villas" id={`${idPrefix}-villas`} hint="There are five.">
          <Select name="villas" defaultValue="1">
            <option value="1">One villa</option>
            <option value="2">Two villas</option>
            <option value="3">Three villas</option>
            <option value="4">Four villas</option>
            <option value="5">All five villas</option>
          </Select>
        </Field>
      </div>
      <Field label="Anything we should know" id={`${idPrefix}-message`} optional>
        <Textarea name="message" placeholder="Arrival time, food preferences, questions" />
      </Field>
      <Field label="A field that is switched off" id={`${idPrefix}-disabled`}>
        <Input name="disabled" defaultValue="Not editable" disabled />
      </Field>
      <div>
        <Checkbox
          name="consent"
          id={`${idPrefix}-consent`}
          label="I agree that Siri Homestay may use these details to reply to my enquiry."
          hint="Nothing is shared with anyone else."
        />
        <Checkbox
          name="consentMissing"
          id={`${idPrefix}-consent-error`}
          label="A checkbox with an error"
          error="Tick the box to continue."
        />
        <Checkbox name="checked" id={`${idPrefix}-checked`} label="Ticked" defaultChecked />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Send enquiry</Button>
        <Button type="reset" variant="quiet">
          Clear
        </Button>
      </div>
    </form>
  );
}

function FeedbackSample() {
  return (
    <div className="grid gap-4">
      <Notice title="How booking works here">
        Send an enquiry and we confirm availability when we reply.
      </Notice>
      <Notice tone="success" title="Enquiry sent">
        Keep your reference; we will quote it when we call.
      </Notice>
      <Notice tone="warning" title="Check the dates">
        The leaving date must be after the arriving date.
      </Notice>
      <Notice tone="error" title="The enquiry was not sent">
        Please check the marked fields and try again.
      </Notice>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <Badge>Neutral</Badge>
        <Badge tone="accent">Accent</Badge>
        <Badge tone="info">Info</Badge>
        <Badge tone="success">Confirmed</Badge>
        <Badge tone="warning">Tentative</Badge>
        <Badge tone="error">Cancelled</Badge>
        <AskUsBadge />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tag>Exterior</Tag>
        <Tag>Dusk</Tag>
        <Tag>
          <Leaf aria-hidden="true" className="size-3.5" />
          Bamboo
        </Tag>
      </div>
    </div>
  );
}

export default function DesignSystemPage() {
  return (
    <main id="main" tabIndex={-1} className="surface-day">
      <header className="section-y-sm">
        <div className="shell flex flex-col items-start gap-6">
          <Logo className="h-12" />
          <Heading level={1} size="lg">
            Design system
          </Heading>
          <Lead>
            Every token and component of the Siri Homestay site, on both surfaces and in every
            state. This page is for the people building the site and is not part of a production
            build. The written reference is docs/DESIGN_SYSTEM.md. The screen shown when a page
            fails is at{' '}
            <Link className="link" href="/lab/design/error-screen">
              /lab/design/error-screen
            </Link>
            .
          </Lead>
          <nav aria-label="Sections of this page">
            <ul className="flex flex-wrap gap-2">
              {SECTIONS.map(([id, label]) => (
                <li key={id}>
                  <a className="ui-tag" href={`#${id}`}>
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <LabSection
        id="logo"
        title="Logo"
        intro="A redraw of the 2016 logo: one roof line with the upturned eave, a leaf sprig beneath it, the name in Fraunces and the descriptor in spaced Manrope capitals. It awaits the client's approval."
      >
        <BothSurfaces>
          <div className="flex flex-col gap-8">
            <Logo className="h-24" />
            <div className="flex flex-wrap items-end gap-8">
              <Logo className="h-14" />
              <Logo className="h-10" />
              <Logo className="h-8" />
            </div>
            <div className="flex flex-wrap items-end gap-6">
              <Logo variant="mark" className="h-24" />
              <Logo variant="mark" className="h-12" />
              <Logo variant="mark" className="h-8" />
              <Logo variant="mark" className="h-6" />
              <Logo variant="mark" className="h-4" />
            </div>
          </div>
        </BothSurfaces>
      </LabSection>

      <LabSection
        id="colour"
        title="Colour"
        intro="The palette is taken from the property's own materials. Under each swatch: its hex value, then its contrast against plaster-50 and against forest-950."
      >
        {FAMILIES.map(([family, name, origin]) => (
          <Specimen key={family} label={`${name}: ${origin}`}>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-[repeat(11,minmax(0,1fr))]">
              {familyTokens(family).map((token) => (
                <Swatch key={token} token={token} />
              ))}
            </ul>
          </Specimen>
        ))}
        <Specimen label="Text and control pairs, measured">
          <div className="grid gap-4 lg:grid-cols-2">
            <ContrastTable surface="day" />
            <ContrastTable surface="night" />
          </div>
        </Specimen>
        <Specimen label="Fixed pairs">
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {fixedContrastPairs.map((pair) => (
              <li
                key={`${pair.foreground}-${pair.background}`}
                className="rounded-sm p-4 text-sm"
                style={{
                  backgroundColor: palette[pair.background],
                  color: palette[pair.foreground],
                }}
              >
                <span className="block font-bold">
                  {pair.foreground} on {pair.background}
                </span>
                <span className="block tabular-nums">
                  {ratio(contrastRatio(palette[pair.foreground], palette[pair.background]))}
                </span>
                <span className="block text-xs">{pair.use}</span>
              </li>
            ))}
          </ul>
        </Specimen>
      </LabSection>

      <LabSection
        id="type"
        title="Type"
        intro="Fraunces Variable carries the voice, with optical sizing on and the soft axis at 50. Manrope Variable carries the information. Sizes from body upward are fluid between a 360 px and a 1440 px screen."
      >
        <BothSurfaces stack>
          <div className="flex flex-col gap-8">
            {TYPE_SCALE.map(([token, name, className, sample]) => (
              <div key={token} className="grid gap-2 lg:grid-cols-[10rem_minmax(0,1fr)]">
                <p className="pt-2 text-xs text-ink-subtle">
                  {name}
                  <span className="block font-mono">text-{token}</span>
                </p>
                <p className={clsx('ui-heading', className)}>{sample}</p>
              </div>
            ))}
            {TEXT_SCALE.map(([token, className, use]) => (
              <div key={token} className="grid gap-2 lg:grid-cols-[10rem_minmax(0,1fr)]">
                <p className="text-xs text-ink-subtle">
                  <span className="block font-mono">text-{token}</span>
                </p>
                <p
                  className={clsx(
                    className,
                    token === '2xs' && 'font-bold tracking-eyebrow uppercase',
                  )}
                >
                  {use}. {site.description}
                </p>
              </div>
            ))}
          </div>
        </BothSurfaces>
        <BothSurfaces>
          <div className="flex flex-col items-start gap-4">
            <Eyebrow>The estate</Eyebrow>
            <Heading level={3} size="lg">
              Five villas on 4.28 acres
            </Heading>
            <Lead>
              Siri Homestay is a licensed homestay at Joladal, Chikkamagaluru. These are the facts
              of the land and what stands on it.
            </Lead>
            <Prose>
              <p>
                Our home sits within a coffee plantation, with greenery on every side. The woods
                around us are planted with <em>pepper and coffee</em>, and the Western Ghats of
                Karnataka surround us. Read about <a href="#data">the estate in facts</a>.
              </p>
              <h3>What stands on the land</h3>
              <ul>
                <li>Five villas</li>
                <li>A separate dining hall and an on-site kitchen</li>
                <li>A lawn with a volleyball net</li>
              </ul>
              <blockquote>
                You go to bed to the sound of crickets and wake up to birdsong.
              </blockquote>
            </Prose>
          </div>
        </BothSurfaces>
      </LabSection>

      <LabSection
        id="buttons"
        title="Buttons"
        intro="One primary action in a view; secondary for everything else; quiet for text actions. The smallest is 44 px tall."
      >
        <BothSurfaces>
          <ButtonRows />
        </BothSurfaces>
        <Specimen label="Loading, live">
          <div>
            <LoadingButtonDemo />
          </div>
        </Specimen>
      </LabSection>

      <LabSection
        id="forms"
        title="Forms"
        intro="Field ties the label, the hint and the error to its control. Errors say what is wrong and how to put it right."
      >
        <BothSurfaces>
          <FormSample idPrefix="lab-form" />
        </BothSurfaces>
      </LabSection>

      <LabSection id="feedback" title="Feedback">
        <BothSurfaces>
          <FeedbackSample />
        </BothSurfaces>
        <Specimen label="Tags that toggle (filters)">
          <TagFilterDemo />
        </Specimen>
        <Specimen label="Dialog">
          <div className="flex flex-wrap items-start gap-8">
            <ControlledDialogDemo />
            <DialogDisclosure
              trigger="Open from a server page"
              title="Power backup"
              description="DialogDisclosure keeps its own open state."
            >
              <p>A 7.5 kW generator and a 4 kW UPS back up the power supply.</p>
            </DialogDisclosure>
          </div>
        </Specimen>
        <div className="grid gap-8 lg:grid-cols-2">
          <Specimen label="Empty state">
            <EmptyState
              icon={<Inbox />}
              title="No enquiries yet"
              action={<ButtonLink href={site.enquire.href}>Open the enquiry form</ButtonLink>}
            >
              New enquiries from the website appear here as they arrive.
            </EmptyState>
          </Specimen>
          <Specimen label="Skeleton">
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="aspect-[3/2] w-full" />
              <Skeleton shape="text" className="w-2/3" />
              <Skeleton shape="text" className="w-1/2" />
              <div className="flex items-center gap-3">
                <Skeleton shape="circle" className="size-10" />
                <Skeleton shape="text" className="w-40" />
              </div>
            </div>
          </Specimen>
        </div>
      </LabSection>

      <LabSection id="data" title="Data">
        <Specimen label="Stat grid: the estate at a glance">
          <StatGrid items={estateAtAGlance} label="The estate at a glance" />
        </Specimen>
        <BothSurfaces>
          <div className="grid gap-8 sm:grid-cols-2">
            <Stat figure="4.28 acres" label="Total area" />
            <Stat figure="Five" label="Villas" note="Assigned when we confirm a stay." />
          </div>
        </BothSurfaces>
        <Specimen label="Fact list">
          <FactList
            items={[
              ...estateFacts.slice(0, 4),
              {
                id: 'campfire',
                label: 'Campfire',
                value: 'On request',
                note: 'Ask us about a campfire when you enquire.',
                status: 'B',
              },
            ]}
          />
        </Specimen>
        <Specimen label="Table: becomes stacked cards below 768 px">
          <Table
            caption="Estate facts and where they come from"
            columns={FACT_COLUMNS}
            rows={estateFacts.slice(0, 5)}
            rowKey={(fact) => fact.id}
          />
        </Specimen>
        <div className="grid gap-8 lg:grid-cols-2">
          <Specimen label="Pagination">
            <Pagination page={4} pageCount={12} hrefFor={(page) => `?page=${page}#data`} />
          </Specimen>
          <Specimen label="Breadcrumbs">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Stay', href: '/stay' },
                { label: 'The Timber Room' },
              ]}
            />
          </Specimen>
        </div>
        <Specimen label="Cards">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <Heading level={3} size="xs">
                Outline
              </Heading>
              <p className="mt-2 text-sm text-ink-muted">A bordered panel on the raised ground.</p>
            </Card>
            <Card tone="raised">
              <Heading level={3} size="xs">
                Raised
              </Heading>
              <p className="mt-2 text-sm text-ink-muted">Lifted with a forest-tinted shadow.</p>
            </Card>
            <Card tone="plain">
              <Heading level={3} size="xs">
                Plain
              </Heading>
              <p className="mt-2 text-sm text-ink-muted">Only the rule above it.</p>
            </Card>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {(['timber-bed', 'garden-bed', 'white-bed'] as const).map((id, index) => (
              <Card key={id} interactive padding="none" className="overflow-hidden">
                <Photo
                  id={id}
                  sizes="(min-width: 48rem) 30vw, 100vw"
                  fit="cover"
                  focus
                  className="aspect-[4/3]"
                />
                <div className="flex flex-col gap-2 p-5">
                  <Heading level={3} size="xs">
                    <a className="link-cover" href={`#photographs`}>
                      {['The Timber Room', 'The Garden Room', 'The White Room'][index]}
                    </a>
                  </Heading>
                  <p className="text-sm text-ink-muted">
                    An interactive card: one link covers the whole card.
                  </p>
                </div>
              </Card>
            ))}
          </div>
        </Specimen>
      </LabSection>

      <LabSection
        id="photographs"
        title="Photographs"
        intro="Photo renders a picture element from the catalogue: AVIF, WebP and a JPEG fallback, fixed dimensions, and the blurred preview until the file arrives."
      >
        <div className="grid gap-8 lg:grid-cols-2">
          <Specimen label="PhotoFigure, own proportions, catalogue caption">
            <PhotoFigure id="ext-wide-dusk" sizes="(min-width: 64rem) 45vw, 100vw" />
          </Specimen>
          <Specimen label="PhotoFigure, 4/5 crop around the focus point">
            <PhotoFigure
              id="ext-path-night"
              aspect="4/5"
              sizes="(min-width: 64rem) 45vw, 100vw"
              className="max-w-md"
            />
          </Specimen>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Specimen label="fit cover, with focus">
            <Photo
              id="ext-villa-gable"
              sizes="(min-width: 40rem) 30vw, 100vw"
              fit="cover"
              focus
              className="aspect-square rounded-xs"
            />
          </Specimen>
          <Specimen label="fit cover, centred">
            <Photo
              id="ext-villa-gable"
              sizes="(min-width: 40rem) 30vw, 100vw"
              fit="cover"
              className="aspect-square rounded-xs"
            />
          </Specimen>
          <Specimen label="fit contain">
            <Photo
              id="bath-grey"
              sizes="(min-width: 40rem) 30vw, 100vw"
              fit="contain"
              className="aspect-square rounded-xs bg-sunken"
            />
          </Specimen>
        </div>
      </LabSection>

      <LabSection id="site" title="Site blocks">
        <Specimen label="Page hero with a photograph">
          <div className="overflow-hidden rounded-md border border-line">
            <PageHero
              eyebrow="The estate"
              title="Five villas on 4.28 acres"
              lead="Siri Homestay is a licensed homestay at Joladal, Chikkamagaluru. These are the facts of the land and what stands on it."
              photoId="ext-villas-day"
              breadcrumbs={[{ label: 'Home', href: '/' }, { label: 'The estate' }]}
            >
              <ButtonLink href={site.enquire.href}>{site.enquire.label}</ButtonLink>
            </PageHero>
          </div>
        </Specimen>
        <Specimen label="Page hero, text only, on night">
          <div className="surface-night overflow-hidden rounded-md">
            <PageHero
              eyebrow="Food and days"
              title="What there is to eat and do"
              lead="Some of this we can show you in photographs. The rest comes from our older pages, so we ask you to check it with us when you enquire."
            />
          </div>
        </Specimen>
        <BothSurfaces>
          <div className="grid gap-8">
            <AskUs>{askUsNote}</AskUs>
            <ContactBlock showAddress />
          </div>
        </BothSurfaces>
        <Specimen label="Enquire band">
          <div className="overflow-hidden rounded-md">
            <EnquireBand headingLevel={3} />
          </div>
        </Specimen>
        <Specimen label="Structured data (JsonLd): emitted in this page, shown here as text">
          <JsonLd data={lodgingBusinessJsonLd()} />
          <pre
            className="overflow-x-auto rounded-md border border-line bg-sunken p-4 font-mono text-xs leading-relaxed text-ink"
            tabIndex={0}
            role="region"
            aria-label="Structured data as text"
          >
            {JSON.stringify(
              [
                lodgingBusinessJsonLd(),
                breadcrumbJsonLd([
                  { name: 'Home', path: '/' },
                  { name: 'Stay', path: '/stay' },
                ]),
              ],
              null,
              2,
            )}
          </pre>
        </Specimen>
      </LabSection>

      <LabSection
        id="chrome"
        title="Header and footer"
        intro="The header is clear over a cinematic hero and solid everywhere else. Both are shown on night, the surface the site uses, and on day."
      >
        <Specimen label="Header over a hero (top of a cinematic page)">
          <div className="site-frame min-h-0 overflow-hidden rounded-md [&>header]:relative">
            <SiteHeader scrollAware={false} menuId="lab-menu-overlay" />
            <div className="surface-night">
              <div {...HEADER_OVERLAY} className="relative h-[30rem]">
                <Photo
                  id="ext-wide-dusk"
                  sizes="100vw"
                  fit="cover"
                  focus
                  alt=""
                  className="absolute inset-0"
                />
                <div className="absolute inset-0 bg-linear-to-t from-forest-975/90 via-forest-975/40 to-transparent" />
                <div className="shell relative flex h-full flex-col justify-end gap-3 pb-10">
                  <Eyebrow>Joladal, Chikkamagaluru</Eyebrow>
                  <p className="ui-heading ui-heading--display">Siri Homestay</p>
                </div>
              </div>
            </div>
          </div>
        </Specimen>
        <Specimen label="Solid header on night, over a reading page">
          <div className="site-frame min-h-0 overflow-hidden rounded-md border border-line [&>header]:relative">
            <SiteHeader scrollAware={false} menuId="lab-menu-night" />
            <div className="surface-day p-8 text-sm text-ink-muted">Page content on day.</div>
          </div>
        </Specimen>
        <Specimen label="Solid header on day">
          <div className="site-frame min-h-0 overflow-hidden rounded-md border border-line [&>header]:relative">
            <SiteHeader tone="day" scrollAware={false} menuId="lab-menu-day" />
            <div className="surface-day p-8 text-sm text-ink-muted">Page content on day.</div>
          </div>
        </Specimen>
        <Specimen label="Footer on night">
          <div className="overflow-hidden rounded-md">
            <SiteFooter />
          </div>
        </Specimen>
        <Specimen label="Footer on day">
          <div className="overflow-hidden rounded-md border border-line">
            <SiteFooter tone="day" />
          </div>
        </Specimen>
      </LabSection>
    </main>
  );
}
