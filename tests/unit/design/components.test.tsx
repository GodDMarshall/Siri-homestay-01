// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FactList, StatGrid } from '@/components/site/facts';
import { Logo } from '@/components/site/logo';
import { Photo } from '@/components/site/photo';
import { PhotoFigure } from '@/components/site/photo-figure';
import { currentState } from '@/components/site/site-nav';
import {
  Breadcrumbs,
  Button,
  ButtonLink,
  Checkbox,
  DateField,
  Field,
  Heading,
  Input,
  Notice,
  Pagination,
  Table,
  paginationRange,
} from '@/components/ui';
import { getMedia } from '@/content/media';

afterEach(cleanup);

describe('Photo', () => {
  const item = getMedia('ext-wide-dusk');

  it('renders AVIF and WebP sources and the JPEG fallback from the manifest', () => {
    const { container } = render(<Photo id="ext-wide-dusk" sizes="100vw" />);
    const picture = container.querySelector('picture');
    expect(picture).not.toBeNull();
    const sources = [...container.querySelectorAll('source')];
    expect(sources.map((source) => source.getAttribute('type'))).toEqual([
      'image/avif',
      'image/webp',
    ]);
    for (const source of sources) {
      expect(source.getAttribute('sizes')).toBe('100vw');
    }
    expect(sources[0]?.getAttribute('srcset')).toContain(`${item.avif[0]?.src} 480w`);
    expect(sources[1]?.getAttribute('srcset')).toContain(`${item.webp[0]?.src} 480w`);
    const img = screen.getByRole('img');
    // The image is a direct child of the picture, after the sources.
    expect(img.parentElement).toBe(picture);
    expect(picture?.lastElementChild).toBe(img);
    expect(img.getAttribute('src')).toBe(item.jpeg.src);
  });

  it('reserves its space, loads lazily and decodes off the main thread by default', () => {
    render(<Photo id="ext-wide-dusk" sizes="100vw" />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('width')).toBe(String(item.jpeg.width));
    expect(img.getAttribute('height')).toBe(String(item.jpeg.height));
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(img.getAttribute('fetchpriority')).toBeNull();
    expect(img.getAttribute('alt')).toBe(item.alt);
  });

  it('shows the dominant colour and the blurred preview behind the photograph', () => {
    const { container } = render(<Photo id="ext-wide-dusk" sizes="100vw" />);
    const picture = container.querySelector('picture');
    expect(picture?.style.backgroundColor).not.toBe('');
    expect(picture?.style.backgroundImage).toContain('data:image/webp;base64,');
  });

  it('loads at once with high priority when asked', () => {
    render(<Photo id="ext-wide-dusk" sizes="100vw" priority />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('loading')).toBe('eager');
    expect(img.getAttribute('fetchpriority')).toBe('high');
  });

  it('positions a cover crop on the focus point only when focus is set', () => {
    const { container, rerender } = render(
      <Photo
        id="ext-wide-dusk"
        sizes="100vw"
        fit="cover"
        focus
        className="box"
        imgClassName="inner"
      />,
    );
    const picture = container.querySelector('picture');
    expect(picture?.className).toContain('site-photo--cover');
    expect(picture?.className).toContain('box');
    const img = container.querySelector('img');
    expect(img?.className).toBe('inner');
    expect(img?.style.objectPosition).toBe(`${item.focus.x * 100}% ${item.focus.y * 100}%`);
    rerender(<Photo id="ext-wide-dusk" sizes="100vw" fit="cover" />);
    expect(container.querySelector('img')?.style.objectPosition).toBe('');
  });

  it('leaves the backdrop out when the photograph is contained', () => {
    const { container } = render(<Photo id="bath-grey" sizes="50vw" fit="contain" />);
    const picture = container.querySelector('picture');
    expect(picture?.className).toContain('site-photo--contain');
    expect(picture?.style.backgroundImage).toBe('');
  });

  it('accepts a replacement text alternative, including an empty one for decoration', () => {
    const { container, rerender } = render(
      <Photo id="ext-wide-dusk" sizes="100vw" alt="The villas at dusk" />,
    );
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('The villas at dusk');
    rerender(<Photo id="ext-wide-dusk" sizes="100vw" alt="" />);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('shows the catalogue caption in a figure unless one is given', () => {
    const { rerender } = render(<PhotoFigure id="ext-wide-dusk" sizes="100vw" />);
    const figure = screen.getByRole('figure');
    expect(within(figure).getByText(item.caption)).toBeTruthy();
    rerender(<PhotoFigure id="ext-wide-dusk" sizes="100vw" caption="Two villas, 2016" />);
    expect(within(screen.getByRole('figure')).getByText('Two villas, 2016')).toBeTruthy();
  });
});

describe('Field', () => {
  it('ties the label to the control', () => {
    render(
      <Field label="Your name" required>
        <Input name="name" />
      </Field>,
    );
    const input = screen.getByLabelText('Your name');
    expect(input.getAttribute('name')).toBe('name');
    expect(input.hasAttribute('required')).toBe(true);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('describes the control with the hint and the error, and marks it invalid', () => {
    render(
      <Field
        label="Email address"
        id="email"
        hint="We reply to this address."
        error="Enter an email address."
      >
        <Input name="email" type="email" />
      </Field>,
    );
    const input = screen.getByLabelText('Email address');
    expect(input.id).toBe('email');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('email-hint email-error');
    expect(document.getElementById('email-hint')?.textContent).toBe('We reply to this address.');
    expect(document.getElementById('email-error')?.textContent).toBe('Enter an email address.');
    // The error sits in a live region so that it is announced when it appears.
    expect(document.getElementById('email-error')?.parentElement?.getAttribute('aria-live')).toBe(
      'polite',
    );
  });

  it('treats an empty error as no error', () => {
    render(
      <Field label="Arriving" error="">
        <DateField name="checkIn" min="2026-11-13" max="2027-11-13" />
      </Field>,
    );
    const input = screen.getByLabelText('Arriving');
    expect(input.getAttribute('type')).toBe('date');
    expect(input.getAttribute('min')).toBe('2026-11-13');
    expect(input.getAttribute('max')).toBe('2027-11-13');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('hands the wiring to a function child', () => {
    render(
      <Field label="Message" hint="Anything we should know.">
        {(control) => (
          <div>
            <textarea {...control} name="message" />
          </div>
        )}
      </Field>,
    );
    const textarea = screen.getByLabelText('Message');
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea.getAttribute('aria-describedby')).toMatch(/-hint$/);
  });

  it('connects a checkbox to its label, hint and error', () => {
    render(
      <Checkbox
        name="consent"
        id="consent"
        label="I agree"
        hint="Required."
        error="Tick the box."
      />,
    );
    const box = screen.getByLabelText('I agree');
    expect(box.getAttribute('type')).toBe('checkbox');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(box.getAttribute('aria-describedby')).toBe('consent-hint consent-error');
  });
});

describe('Button', () => {
  it('is a plain button by default and never submits by accident', () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('ui-btn--primary');
  });

  it('blocks presses and reports busy while loading', () => {
    render(
      <Button loading loadingLabel="Sending">
        Send
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Sending' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('renders outside links as plain anchors and protects new tabs', () => {
    render(
      <>
        <ButtonLink href="tel:+919845451273">Call</ButtonLink>
        <ButtonLink href="https://www.google.com/maps" target="_blank">
          Map
        </ButtonLink>
        <ButtonLink href="/enquire" variant="secondary" size="lg">
          Enquire
        </ButtonLink>
      </>,
    );
    expect(screen.getByRole('link', { name: 'Call' }).getAttribute('href')).toBe(
      'tel:+919845451273',
    );
    expect(screen.getByRole('link', { name: 'Map' }).getAttribute('rel')).toBe(
      'noopener noreferrer',
    );
    const enquire = screen.getByRole('link', { name: 'Enquire' });
    expect(enquire.getAttribute('href')).toBe('/enquire');
    expect(enquire.className).toContain('ui-btn--secondary');
    expect(enquire.className).toContain('ui-btn--lg');
  });
});

describe('Notice', () => {
  it('is silent unless it reports a result', () => {
    const { rerender } = render(<Notice title="How booking works">We confirm by reply.</Notice>);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(
      <Notice tone="error" live>
        Not sent.
      </Notice>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Not sent.');
    rerender(
      <Notice tone="success" live>
        Sent.
      </Notice>,
    );
    expect(screen.getByRole('status').textContent).toContain('Sent.');
  });
});

describe('Heading', () => {
  it('takes its tag from the level and its size from the size', () => {
    render(
      <Heading level={2} size="display">
        The estate
      </Heading>,
    );
    const heading = screen.getByRole('heading', { level: 2, name: 'The estate' });
    expect(heading.className).toContain('ui-heading--display');
  });
});

describe('Pagination', () => {
  it('shows the first, last and neighbouring pages with gaps between', () => {
    expect(paginationRange(5, 12)).toEqual([1, null, 4, 5, 6, null, 12]);
    expect(paginationRange(1, 12)).toEqual([1, 2, null, 12]);
    expect(paginationRange(12, 12)).toEqual([1, null, 11, 12]);
    expect(paginationRange(2, 3)).toEqual([1, 2, 3]);
    expect(paginationRange(1, 1)).toEqual([1]);
  });

  it('fills a gap of a single page instead of showing an ellipsis', () => {
    expect(paginationRange(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('marks the current page and links the others', () => {
    render(<Pagination page={2} pageCount={3} hrefFor={(page) => `/list?page=${page}`} />);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Page 2');
    expect(within(nav).getByRole('link', { name: 'Page 3' }).getAttribute('href')).toBe(
      '/list?page=3',
    );
    expect(within(nav).getByRole('link', { name: 'Previous' }).getAttribute('href')).toBe(
      '/list?page=1',
    );
  });

  it('renders nothing for a single page', () => {
    const { container } = render(<Pagination page={1} pageCount={1} hrefFor={() => '/'} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('Breadcrumbs', () => {
  it('links every step but the current page', () => {
    render(
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'Stay', href: '/stay' },
          { label: 'The Timber Room' },
        ]}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).getAllByRole('link')).toHaveLength(2);
    expect(within(nav).getByText('The Timber Room').getAttribute('aria-current')).toBe('page');
  });
});

describe('Table', () => {
  const rows = [
    { id: 'area', label: 'Total area', value: '4.28 acres' },
    { id: 'villas', label: 'Villas', value: 'Five' },
  ];

  it('keeps table semantics and labels every cell for the stacked layout', () => {
    render(
      <Table
        caption="Estate facts"
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          { key: 'label', header: 'Fact', cell: (row) => row.label, rowHeader: true },
          { key: 'value', header: 'Value', cell: (row) => row.value, align: 'end' },
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Estate facts' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    const header = within(table).getByRole('rowheader', { name: 'Total area' });
    expect(header.querySelector('.ui-table__label')?.textContent).toBe('Fact');
    expect(header.querySelector('.ui-table__label')?.getAttribute('aria-hidden')).toBe('true');
    const cell = within(table).getByRole('cell', { name: '4.28 acres' });
    expect(cell.className).toContain('ui-table__cell--end');
  });
});

describe('facts', () => {
  it('reads each label before its figure', () => {
    render(
      <StatGrid
        label="The estate at a glance"
        items={[{ id: 'area', figure: '4.28 acres', label: 'Total area' }]}
      />,
    );
    const term = screen.getByRole('term');
    expect(term.textContent).toBe('Total area');
    expect(screen.getByRole('definition').textContent).toBe('4.28 acres');
  });

  it('badges only the items that are to be asked about', () => {
    render(
      <FactList
        items={[
          { id: 'villas', label: 'Villas', value: 'Five', status: 'A' },
          { id: 'campfire', label: 'Campfire', value: 'On request', status: 'B' },
        ]}
      />,
    );
    expect(screen.getAllByText('Ask us')).toHaveLength(1);
    const badge = screen.getByText('Ask us');
    expect(badge.closest('.site-facts__row')?.textContent).toContain('Campfire');
  });
});

describe('Logo', () => {
  it('names the homestay, or stays silent inside a link that already does', () => {
    const { container, rerender } = render(<Logo />);
    expect(screen.getByRole('img', { name: 'Siri Homestay' })).toBeTruthy();
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 130 48');
    rerender(<Logo variant="mark" label="" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 48 48');
    expect(svg?.querySelector('text')).toBeNull();
  });
});

describe('current page in the navigation', () => {
  it('marks the page itself and the section it belongs to', () => {
    expect(currentState('/stay', '/stay')).toBe('page');
    expect(currentState('/stay/timber-room', '/stay')).toBe('true');
    expect(currentState('/estate', '/stay')).toBeUndefined();
    expect(currentState('/stayover', '/stay')).toBeUndefined();
    expect(currentState('/', '/')).toBe('page');
    expect(currentState('/stay', '/')).toBeUndefined();
  });
});
